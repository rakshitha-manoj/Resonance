#pragma once
#include <stdint.h>
#include <stdbool.h>

/**
 * @file shm_packet.h
 * @brief Binary typed packet definitions for Resonance 2.0 ESP-NOW wireless sensor network.
 * 
 * Sized strictly under the ESP-NOW maximum payload limit (250 bytes).
 * Uses packed structures with little-endian byte ordering and CRC16-CCITT integrity verification.
 */

#pragma pack(push, 1)

#define SHM_MAGIC_0 0x52  // 'R'
#define SHM_MAGIC_1 0x45  // 'E'
#define SHM_PROTOCOL_VERSION 0x02

enum SHMMessageType : uint8_t {
    MSG_REGISTRATION      = 0x01,  ///< Node announces presence on boot
    MSG_HEARTBEAT         = 0x02,  ///< 1 Hz node health, battery, temperature
    MSG_SYNC_BEACON       = 0x03,  ///< Coordinator broadcast for microsecond clock alignment
    MSG_FEATURE_FRAME     = 0x04,  ///< 1.28 s window features and local ML classification
    MSG_ALERT_EVENT       = 0x05,  ///< Immediate event-triggered threshold alarm
    MSG_COORDINATOR_ACK   = 0x06   ///< Acknowledgment from coordinator
};

struct SHMHeader {
    uint8_t magic[2];      ///< 'R', 'E'
    uint8_t version;       ///< 0x02
    uint8_t msg_type;      ///< SHMMessageType
    uint8_t node_id;       ///< Unique Node ID (1, 2, 3...)
    uint8_t floor_id;      ///< Building Floor ID (1 = Ground, 2 = 1st Floor, etc.)
    uint16_t seq_num;      ///< Monotonically increasing packet sequence counter
    uint64_t timestamp_us; ///< Microsecond acquisition timestamp (aligned to sync clock)
    uint8_t payload_len;   ///< Length of payload body
};

struct PayloadRegistration {
    uint8_t sensor_type;       ///< 1 = MPU6050, 2 = ADXL355, 3 = ADXL345
    uint16_t sampling_rate_hz; ///< E.g. 100 Hz
    uint16_t window_size;      ///< E.g. 128 samples
    uint16_t firmware_ver;     ///< Major.Minor as 0x0200
    uint16_t model_ver;        ///< Major.Minor as 0x0100 (dt_d3)
    char location_tag[16];     ///< E.g. "FL3_CORNER_N"
};

struct PayloadHeartbeat {
    uint32_t uptime_s;         ///< Node continuous uptime in seconds
    uint32_t free_heap_bytes;  ///< ESP32 available RAM
    int16_t temperature_c_x10; ///< Temperature in degC * 10 (e.g. 254 = 25.4 C)
    uint8_t current_state;     ///< 0 = Normal, 1 = Abnormal, 2 = Faulty
    uint8_t sync_quality;      ///< 0-100% sync indicator
    int8_t rssi;               ///< Last received signal strength (dBm)
};

struct PayloadSyncBeacon {
    uint64_t master_time_us;   ///< Coordinator microsecond clock reference
    uint32_t epoch_id;         ///< Master session identifier
    uint16_t beacon_seq;       ///< Beacon sequence number
    uint8_t active_nodes;      ///< Number of recognized active nodes
};

struct PayloadFeatureFrame {
    uint32_t window_id;        ///< Monotonically increasing window index
    uint8_t raw_class;         ///< 0 = normal, 1 = abnormal, 2 = faulty
    uint8_t smoothed_state;    ///< Filtered state after 2-of-3 voting
    uint16_t feat_calc_us;     ///< Feature calculation duration (microseconds)
    uint16_t tree_calc_us;     ///< Tree inference duration (microseconds)
    
    // Extracted features:
    float az_std;              ///< Z acceleration standard deviation
    float az_kurt;             ///< Z acceleration excess kurtosis
    float az_domfreq;          ///< Z acceleration dominant frequency (Hz)
    float gx_std;              ///< X gyroscope standard deviation (or Ay std)
    float gx_domfreq;          ///< X gyroscope dominant frequency (Hz)
    float ax_std;              ///< X acceleration standard deviation
    float ay_std;              ///< Y acceleration standard deviation
};

struct PayloadAlertEvent {
    uint32_t window_id;
    uint8_t severity;          ///< 1 = Advisory, 2 = Warning, 3 = Critical
    uint8_t trigger_feature;   ///< Index of feature that exceeded bounds
    float trigger_value;       ///< Measured value
    float threshold_value;     ///< Exceeded threshold
};

struct SHMPacket {
    SHMHeader header;
    union {
        PayloadRegistration reg;
        PayloadHeartbeat heartbeat;
        PayloadSyncBeacon sync;
        PayloadFeatureFrame feature;
        PayloadAlertEvent alert;
        uint8_t raw_bytes[220];
    } payload;
    uint16_t crc16;            ///< CRC-16 CCITT over header + payload
};

#pragma pack(pop)

// CRC-16-CCITT implementation (Polynomial: 0x1021, Init: 0xFFFF)
static inline uint16_t shm_crc16(const uint8_t *data, size_t length) {
    uint16_t crc = 0xFFFF;
    for (size_t i = 0; i < length; i++) {
        crc ^= (uint16_t)data[i] << 8;
        for (uint8_t bit = 0; bit < 8; bit++) {
            if (crc & 0x8000) {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    return crc;
}

static inline void shm_prepare_packet(SHMPacket *pkt) {
    pkt->header.magic[0] = SHM_MAGIC_0;
    pkt->header.magic[1] = SHM_MAGIC_1;
    pkt->header.version = SHM_PROTOCOL_VERSION;
    size_t data_len = sizeof(SHMHeader) + pkt->header.payload_len;
    pkt->crc16 = shm_crc16((const uint8_t*)pkt, data_len);
}

static inline bool shm_verify_packet(const SHMPacket *pkt, size_t received_len) {
    if (received_len < sizeof(SHMHeader) + sizeof(uint16_t)) return false;
    if (pkt->header.magic[0] != SHM_MAGIC_0 || pkt->header.magic[1] != SHM_MAGIC_1) return false;
    if (pkt->header.version != SHM_PROTOCOL_VERSION) return false;
    
    size_t expected_len = sizeof(SHMHeader) + pkt->header.payload_len + sizeof(uint16_t);
    if (received_len != expected_len) return false;

    uint16_t calculated = shm_crc16((const uint8_t*)pkt, sizeof(SHMHeader) + pkt->header.payload_len);
    return (calculated == pkt->crc16);
}

