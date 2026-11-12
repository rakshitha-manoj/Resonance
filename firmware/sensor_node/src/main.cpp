#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "shm_packet.h"
#include "SensorInterface.h"
#include "MPU6050Sensor.h"
#include "ADXL355Sensor.h"
#include "features.h"
#include "smooth.h"

/**
 * @file main.cpp
 * @brief Resonance 2.0 Distributed Sensor Node Firmware.
 *
 * Deployed on multi-floor ESP32 sensor nodes.
 * Features:
 * - Deterministic 100 Hz hardware-timed sampling.
 * - Local 5-feature extraction + on-device Decision Tree classification.
 * - 2-of-3 temporal smoothing.
 * - Microsecond time synchronisation tracking from coordinator beacons.
 * - ESP-NOW wireless transmission with fallback local logging.
 */

// Node Specific Configuration (Set per deployed node)
#ifndef NODE_ID
#define NODE_ID 1
#endif

#ifndef FLOOR_ID
#define FLOOR_ID 3
#endif

#ifndef LOCATION_TAG
#define LOCATION_TAG "FL3_CENTER"
#endif

#define WIFI_CHANNEL 1
#define HEARTBEAT_INTERVAL_MS 1000

// Coordinator broadcast address
static uint8_t coordinator_mac[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

// Choose active sensor (MPU6050 baseline or ADXL355 precision)
#ifdef USE_ADXL355
static ADXL355Sensor sensor(5);
#else
static MPU6050Sensor sensor(21, 22);
#endif

static int16_t az_buf[WIN_N];
static int16_t gx_buf[WIN_N];
static int sample_idx = 0;
static uint32_t window_seq = 0;
static uint16_t packet_seq = 0;
static uint32_t next_sample_us = 0;
static uint32_t first_sample_us = 0;
static uint32_t next_heartbeat_ms = 0;

static int8_t hist[3] = {-1, -1, -1};
static int smoothed_state = 0;

// Clock Synchronisation State
static int64_t clock_offset_us = 0;
static bool is_synchronized = false;
static uint32_t last_sync_ms = 0;

void on_beacon_received(const uint8_t *mac, const uint8_t *incoming_data, int len) {
    if (len < (int)(sizeof(SHMHeader) + sizeof(uint16_t))) return;

    const SHMPacket *pkt = (const SHMPacket*)incoming_data;
    if (!shm_verify_packet(pkt, (size_t)len)) return;

    if (pkt->header.msg_type == MSG_SYNC_BEACON) {
        uint64_t local_now_us = (uint64_t)micros();
        uint64_t master_time_us = pkt->payload.sync.master_time_us;
        
        // Calculate offset: master - local
        clock_offset_us = (int64_t)master_time_us - (int64_t)local_now_us;
        is_synchronized = true;
        last_sync_ms = millis();
    }
}

uint64_t get_synchronized_time_us() {
    return (uint64_t)((int64_t)micros() + clock_offset_us);
}

void send_registration() {
    SHMPacket pkt;
    memset(&pkt, 0, sizeof(SHMPacket));

    pkt.header.msg_type = MSG_REGISTRATION;
    pkt.header.node_id = NODE_ID;
    pkt.header.floor_id = FLOOR_ID;
    pkt.header.seq_num = packet_seq++;
    pkt.header.timestamp_us = get_synchronized_time_us();
    pkt.header.payload_len = sizeof(PayloadRegistration);

    pkt.payload.reg.sensor_type = (uint8_t)sensor.getType();
    pkt.payload.reg.sampling_rate_hz = 100;
    pkt.payload.reg.window_size = WIN_N;
    pkt.payload.reg.firmware_ver = 0x0200;
    pkt.payload.reg.model_ver = 0x0100;
    strncpy(pkt.payload.reg.location_tag, LOCATION_TAG, sizeof(pkt.payload.reg.location_tag) - 1);

    shm_prepare_packet(&pkt);
    size_t total_len = sizeof(SHMHeader) + sizeof(PayloadRegistration) + sizeof(uint16_t);
    esp_now_send(coordinator_mac, (const uint8_t*)&pkt, total_len);
}

void send_heartbeat() {
    SHMPacket pkt;
    memset(&pkt, 0, sizeof(SHMPacket));

    pkt.header.msg_type = MSG_HEARTBEAT;
    pkt.header.node_id = NODE_ID;
    pkt.header.floor_id = FLOOR_ID;
    pkt.header.seq_num = packet_seq++;
    pkt.header.timestamp_us = get_synchronized_time_us();
    pkt.header.payload_len = sizeof(PayloadHeartbeat);

    pkt.payload.heartbeat.uptime_s = millis() / 1000;
    pkt.payload.heartbeat.free_heap_bytes = esp_get_free_heap_size();
    pkt.payload.heartbeat.temperature_c_x10 = (int16_t)(sensor.readTemperature() * 10.0f);
    pkt.payload.heartbeat.current_state = (uint8_t)smoothed_state;
    pkt.payload.heartbeat.sync_quality = is_synchronized ? 100 : 0;
    pkt.payload.heartbeat.rssi = 0;

    shm_prepare_packet(&pkt);
    size_t total_len = sizeof(SHMHeader) + sizeof(PayloadHeartbeat) + sizeof(uint16_t);
    esp_now_send(coordinator_mac, (const uint8_t*)&pkt, total_len);
}

void send_feature_frame(int raw_c, int smooth_s, const float *f, uint32_t t_feat_us, uint32_t t_tree_us) {
    SHMPacket pkt;
    memset(&pkt, 0, sizeof(SHMPacket));

    pkt.header.msg_type = MSG_FEATURE_FRAME;
    pkt.header.node_id = NODE_ID;
    pkt.header.floor_id = FLOOR_ID;
    pkt.header.seq_num = packet_seq++;
    pkt.header.timestamp_us = get_synchronized_time_us();
    pkt.header.payload_len = sizeof(PayloadFeatureFrame);

    pkt.payload.feature.window_id = window_seq;
    pkt.payload.feature.raw_class = (uint8_t)raw_c;
    pkt.payload.feature.smoothed_state = (uint8_t)smooth_s;
    pkt.payload.feature.feat_calc_us = (uint16_t)t_feat_us;
    pkt.payload.feature.tree_calc_us = (uint16_t)t_tree_us;

    pkt.payload.feature.az_std = f[0];
    pkt.payload.feature.az_kurt = f[1];
    pkt.payload.feature.az_domfreq = f[2];
    pkt.payload.feature.gx_std = f[3];
    pkt.payload.feature.gx_domfreq = f[4];
    pkt.payload.feature.ax_std = 0.0f;
    pkt.payload.feature.ay_std = 0.0f;

    shm_prepare_packet(&pkt);
    size_t total_len = sizeof(SHMHeader) + sizeof(PayloadFeatureFrame) + sizeof(uint16_t);
    esp_now_send(coordinator_mac, (const uint8_t*)&pkt, total_len);
}

void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.printf("{\"boot\":\"node\",\"id\":%u,\"floor\":%u,\"sensor\":\"%s\"}\r\n", 
                  NODE_ID, FLOOR_ID, sensor.getName());

    if (!sensor.begin() || !sensor.configure()) {
        Serial.println("{\"error\":\"sensor_config_fail\"}");
        while (true) delay(1000);
    }
    Serial.println("{\"sensor_status\":\"configured_ok\"}");

    WiFi.mode(WIFI_STA);
    esp_wifi_set_promiscuous(true);
    esp_wifi_set_channel(WIFI_CHANNEL, WIFI_SECOND_CHAN_NONE);
    esp_wifi_set_promiscuous(false);

    if (esp_now_init() != ESP_OK) {
        Serial.println("{\"error\":\"esp_now_init_fail\"}");
        while (true) delay(1000);
    }

    esp_now_peer_info_t peerInfo;
    memset(&peerInfo, 0, sizeof(peerInfo));
    memcpy(peerInfo.peer_addr, coordinator_mac, 6);
    peerInfo.channel = WIFI_CHANNEL;
    peerInfo.encrypt = false;
    esp_now_add_peer(&peerInfo);

    esp_now_register_recv_cb(on_beacon_received);

    send_registration();
    next_heartbeat_ms = millis() + HEARTBEAT_INTERVAL_MS;
    next_sample_us = micros() + 10000;
}

void loop() {
    // 1. Maintain deterministic 100 Hz sampling (10 ms pace)
    while ((int32_t)(micros() - next_sample_us) < 0) {}
    uint32_t now_us = micros();
    next_sample_us += 10000;

    SensorDataRaw raw;
    sensor.readRaw(raw);

    if (sample_idx == 0) first_sample_us = now_us;
    az_buf[sample_idx] = (int16_t)raw.az;
    gx_buf[sample_idx] = (int16_t)raw.gx;

    sample_idx++;

    // 2. Window completion: 128 samples accumulated
    if (sample_idx >= WIN_N) {
        float f[5];
        uint32_t t0 = micros();
        features(az_buf, gx_buf, f);
        uint32_t t1 = micros();
        int raw_class = classify(f);
        uint32_t t2 = micros();

        smoothed_state = smooth_update(hist, raw_class, smoothed_state);

        // Transmit feature packet to coordinator
        send_feature_frame(raw_class, smoothed_state, f, (t1 - t0), (t2 - t1));

        // Local serial telemetry fallback (preserves Resonance 1.0 logging format)
        const char *class_names[] = {"normal", "abnormal", "faulty"};
        Serial.printf("%u,%s,%s,%u,%u,%u\r\n", 
                      (unsigned)window_seq++, class_names[raw_class], class_names[smoothed_state],
                      (unsigned)(t1 - t0), (unsigned)(t2 - t1), (unsigned)(now_us - first_sample_us));

        sample_idx = 0;
        next_sample_us = micros() + 10000;
    }

    // 3. Periodic 1 Hz heartbeat
    uint32_t now_ms = millis();
    if (now_ms >= next_heartbeat_ms) {
        send_heartbeat();
        next_heartbeat_ms = now_ms + HEARTBEAT_INTERVAL_MS;
        if (now_ms - last_sync_ms > 15000) {
            is_synchronized = false;
        }
    }
}
