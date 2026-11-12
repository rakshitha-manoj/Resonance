#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "shm_packet.h"

/**
 * @file main.cpp
 * @brief Resonance 2.0 Master Coordinator Firmware.
 * 
 * Responsibilities:
 * 1. Coordinates the multi-node ESP-NOW sensor network (3+ nodes).
 * 2. Broadcasts periodic microsecond synchronisation beacons.
 * 3. Tracks active node registration, sequence numbers, packet loss, and RSSI.
 * 4. Bridges verified sensor frames to Gateway/Backend via high-speed UART Serial JSON.
 */

#define WIFI_CHANNEL 1
#define MAX_NODES 16
#define SYNC_INTERVAL_MS 5000
#define NODE_TIMEOUT_MS 6000

struct NodeRecord {
    uint8_t node_id;
    uint8_t floor_id;
    uint8_t mac[6];
    bool is_registered;
    uint32_t last_seen_ms;
    uint16_t last_seq_num;
    uint32_t packets_received;
    uint32_t packets_lost;
    int8_t last_rssi;
    uint8_t last_state;
    char location[16];
};

static NodeRecord node_table[MAX_NODES];
static uint8_t active_node_count = 0;
static uint16_t beacon_counter = 0;
static uint32_t next_beacon_ms = 0;
static uint32_t epoch_session_id = 0;

// Broadcast MAC address (FF:FF:FF:FF:FF:FF)
static uint8_t broadcast_mac[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

NodeRecord* get_or_create_node(uint8_t node_id, const uint8_t *mac) {
    for (int i = 0; i < MAX_NODES; i++) {
        if (node_table[i].is_registered && node_table[i].node_id == node_id) {
            return &node_table[i];
        }
    }
    // New node slot
    for (int i = 0; i < MAX_NODES; i++) {
        if (!node_table[i].is_registered) {
            node_table[i].node_id = node_id;
            node_table[i].is_registered = true;
            memcpy(node_table[i].mac, mac, 6);
            node_table[i].packets_received = 0;
            node_table[i].packets_lost = 0;
            active_node_count++;
            return &node_table[i];
        }
    }
    return nullptr;
}

void send_sync_beacon() {
    SHMPacket beacon_pkt;
    memset(&beacon_pkt, 0, sizeof(SHMPacket));

    beacon_pkt.header.msg_type = MSG_SYNC_BEACON;
    beacon_pkt.header.node_id = 0; // 0 = Coordinator
    beacon_pkt.header.floor_id = 0;
    beacon_pkt.header.seq_num = beacon_counter++;
    beacon_pkt.header.timestamp_us = (uint64_t)micros();
    beacon_pkt.header.payload_len = sizeof(PayloadSyncBeacon);

    beacon_pkt.payload.sync.master_time_us = (uint64_t)micros();
    beacon_pkt.payload.sync.epoch_id = epoch_session_id;
    beacon_pkt.payload.sync.beacon_seq = beacon_counter;
    beacon_pkt.payload.sync.active_nodes = active_node_count;

    shm_prepare_packet(&beacon_pkt);
    size_t total_len = sizeof(SHMHeader) + sizeof(PayloadSyncBeacon) + sizeof(uint16_t);

    esp_now_send(broadcast_mac, (const uint8_t*)&beacon_pkt, total_len);
}

void on_data_received(const uint8_t *mac, const uint8_t *incoming_data, int len) {
    if (len < (int)(sizeof(SHMHeader) + sizeof(uint16_t))) return;

    const SHMPacket *pkt = (const SHMPacket*)incoming_data;
    if (!shm_verify_packet(pkt, (size_t)len)) {
        Serial.println("{\"event\":\"crc_error\"}");
        return;
    }

    uint8_t nid = pkt->header.node_id;
    NodeRecord *node = get_or_create_node(nid, mac);
    if (!node) return;

    node->last_seen_ms = millis();
    node->floor_id = pkt->header.floor_id;

    // Packet sequence & loss tracking
    if (node->packets_received > 0) {
        uint16_t expected_seq = node->last_seq_num + 1;
        if (pkt->header.seq_num > expected_seq) {
            node->packets_lost += (pkt->header.seq_num - expected_seq);
        }
    }
    node->last_seq_num = pkt->header.seq_num;
    node->packets_received++;

    // Process message type
    switch (pkt->header.msg_type) {
        case MSG_REGISTRATION: {
            strncpy(node->location, pkt->payload.reg.location_tag, sizeof(node->location) - 1);
            Serial.printf("{\"event\":\"node_reg\",\"node_id\":%u,\"floor\":%u,\"sensor\":%u,\"loc\":\"%s\"}\r\n",
                          nid, node->floor_id, pkt->payload.reg.sensor_type, node->location);
            break;
        }

        case MSG_HEARTBEAT: {
            node->last_state = pkt->payload.heartbeat.current_state;
            float temp = pkt->payload.heartbeat.temperature_c_x10 / 10.0f;
            float pdr = (node->packets_received + node->packets_lost > 0) ? 
                        ((float)node->packets_received / (node->packets_received + node->packets_lost)) * 100.0f : 100.0f;

            Serial.printf("{\"event\":\"heartbeat\",\"node_id\":%u,\"floor\":%u,\"uptime\":%u,\"free_heap\":%u,\"temp\":%.1f,\"state\":%u,\"pdr\":%.1f}\r\n",
                          nid, node->floor_id, (unsigned)pkt->payload.heartbeat.uptime_s, 
                          (unsigned)pkt->payload.heartbeat.free_heap_bytes, temp, node->last_state, pdr);
            break;
        }

        case MSG_FEATURE_FRAME: {
            const char* class_names[] = {"normal", "abnormal", "faulty"};
            uint8_t c = pkt->payload.feature.raw_class;
            uint8_t s = pkt->payload.feature.smoothed_state;
            node->last_state = s;

            Serial.printf("{\"event\":\"vibration\",\"node_id\":%u,\"floor\":%u,\"window\":%u,\"raw\":\"%s\",\"state\":\"%s\","
                          "\"az_std\":%.3f,\"az_kurt\":%.3f,\"az_dom\":%.2f,\"gx_std\":%.3f,\"gx_dom\":%.2f,"
                          "\"feat_us\":%u,\"tree_us\":%u,\"t_us\":%llu}\r\n",
                          nid, node->floor_id, (unsigned)pkt->payload.feature.window_id,
                          (c <= 2 ? class_names[c] : "unknown"), (s <= 2 ? class_names[s] : "unknown"),
                          pkt->payload.feature.az_std, pkt->payload.feature.az_kurt, pkt->payload.feature.az_domfreq,
                          pkt->payload.feature.gx_std, pkt->payload.feature.gx_domfreq,
                          pkt->payload.feature.feat_calc_us, pkt->payload.feature.tree_calc_us,
                          (unsigned long long)pkt->header.timestamp_us);
            break;
        }

        case MSG_ALERT_EVENT: {
            Serial.printf("{\"event\":\"alert\",\"node_id\":%u,\"floor\":%u,\"severity\":%u,\"trigger\":%u,\"val\":%.3f,\"thresh\":%.3f}\r\n",
                          nid, node->floor_id, pkt->payload.alert.severity, pkt->payload.alert.trigger_feature,
                          pkt->payload.alert.trigger_value, pkt->payload.alert.threshold_value);
            break;
        }

        default:
            break;
    }
}

void check_node_timeouts() {
    uint32_t now = millis();
    for (int i = 0; i < MAX_NODES; i++) {
        if (node_table[i].is_registered && (now - node_table[i].last_seen_ms > NODE_TIMEOUT_MS)) {
            Serial.printf("{\"event\":\"node_timeout\",\"node_id\":%u,\"floor\":%u,\"last_seen_ms_ago\":%u}\r\n",
                          node_table[i].node_id, node_table[i].floor_id, (unsigned)(now - node_table[i].last_seen_ms));
            node_table[i].is_registered = false;
            if (active_node_count > 0) active_node_count--;
        }
    }
}

void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("{\"event\":\"coordinator_boot\",\"version\":2.0}");

    epoch_session_id = (uint32_t)esp_random();

    WiFi.mode(WIFI_STA);
    esp_wifi_set_promiscuous(true);
    esp_wifi_set_channel(WIFI_CHANNEL, WIFI_SECOND_CHAN_NONE);
    esp_wifi_set_promiscuous(false);

    if (esp_now_init() != ESP_OK) {
        Serial.println("{\"event\":\"esp_now_fail\"}");
        while (true) delay(1000);
    }

    // Register broadcast peer
    esp_now_peer_info_t peerInfo;
    memset(&peerInfo, 0, sizeof(peerInfo));
    memcpy(peerInfo.peer_addr, broadcast_mac, 6);
    peerInfo.channel = WIFI_CHANNEL;
    peerInfo.encrypt = false;
    esp_now_add_peer(&peerInfo);

    esp_now_register_recv_cb(on_data_received);

    next_beacon_ms = millis() + SYNC_INTERVAL_MS;
    Serial.println("{\"event\":\"coordinator_ready\"}");
}

void loop() {
    uint32_t now = millis();
    if (now >= next_beacon_ms) {
        send_sync_beacon();
        next_beacon_ms = now + SYNC_INTERVAL_MS;
        check_node_timeouts();
    }
    delay(10);
}

