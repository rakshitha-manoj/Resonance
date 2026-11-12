# Resonance 2.0: Communication Protocol Specification

## 1. Network Topology
Resonance 2.0 uses **ESP-NOW** (IEEE 802.11 Action Frames) for high-speed, connectionless, low-latency wireless communication:
* **Operating Frequency:** 2.4 GHz ISM Band, fixed Wi-Fi Channel 1.
* **Topology:** Master-Coordinator Star Network.
* **Node Roles:**
  * **Master Coordinator (ESP32):** Listens for node registration, broadcasts periodic microsecond sync beacons, tracks packet loss/PDR, and streams verified JSON data over UART Serial to the Building Gateway.
  * **Sensor Nodes (ESP32):** 3 or more nodes across building floors (e.g., Roof, Mid-height, Base). Each node runs local sampling and Decision Tree classification, then transmits feature/prediction frames to the Coordinator.

---

## 2. Frame Architecture & Binary Layout
All messages share a standard 17-byte `SHMHeader` followed by a typed payload and a trailing 2-byte CRC-16 checksum.

```
┌─────────────────────────────────┬───────────────────────────────────┬──────────┐
│      SHMHeader (17 Bytes)       │     Typed Payload (13–38 Bytes)   │  CRC-16  │
│ Magic(2) Ver(1) Type(1) ID(1)...│ Registration / Heartbeat / Feature│ (2 Bytes)│
└─────────────────────────────────┴───────────────────────────────────┴──────────┘
```

### 2.1 Header Definition (`SHMHeader`)
| Field | Type | Size | Description |
| :--- | :--- | :--- | :--- |
| `magic` | `uint8_t[2]` | 2 B | Magic sync bytes: `0x52`, `0x45` (`"RE"`) |
| `version` | `uint8_t` | 1 B | Protocol version (`0x02` for Resonance 2.0) |
| `msg_type` | `uint8_t` | 1 B | Message type identifier (1 to 6) |
| `node_id` | `uint8_t` | 1 B | Originating Node ID (1, 2, 3...) |
| `floor_id` | `uint8_t` | 1 B | Building Floor (1 = Ground, 2 = Mid, 3 = Roof) |
| `seq_num` | `uint16_t` | 2 B | Monotonically increasing packet sequence counter |
| `timestamp_us`| `uint64_t` | 8 B | Synchronized microsecond acquisition timestamp |
| `payload_len` | `uint8_t` | 1 B | Length of the payload body |

---

## 3. Message Types

### 3.1 `MSG_REGISTRATION` (`0x01`, 25 Bytes)
Transmitted by each sensor node upon boot:
* `sensor_type`: 1 = MPU6050, 2 = ADXL355.
* `sampling_rate_hz`: E.g. 100 Hz.
* `window_size`: E.g. 128 samples.
* `firmware_ver`, `model_ver`: Version tracking.
* `location_tag[16]`: Human-readable location string (e.g., `"FL3_CENTER"`).

### 3.2 `MSG_HEARTBEAT` (`0x02`, 13 Bytes)
Transmitted every 1,000 ms to verify node health:
* `uptime_s`: Continuous uptime.
* `free_heap_bytes`: Remaining SRAM on ESP32.
* `temperature_c_x10`: Internal sensor temperature ($^\circ\text{C} \times 10$).
* `current_state`: 0 = Normal, 1 = Abnormal, 2 = Faulty.
* `sync_quality`: Synchronisation quality percentage (0–100%).

### 3.3 `MSG_SYNC_BEACON` (`0x03`, 15 Bytes)
Broadcast by the Master Coordinator every 5,000 ms:
* `master_time_us`: Coordinator reference microsecond counter.
* `epoch_id`: Random session ID generated at coordinator boot.
* `beacon_seq`: Beacon sequence number.
* `active_nodes`: Current count of registered active nodes.

### 3.4 `MSG_FEATURE_FRAME` (`0x04`, 38 Bytes)
Transmitted every 1.28 seconds upon window calculation:
* `window_id`: Window counter.
* `raw_class`: Instantaneous ML classification (0/1/2).
* `smoothed_state`: 2-of-3 majority filtered state.
* `feat_calc_us`, `tree_calc_us`: Execution latency benchmarks.
* `az_std`, `az_kurt`, `az_domfreq`: Z-axis vibration features.
* `gx_std`, `gx_domfreq`: Rotational/transverse vibration features.
* `ax_std`, `ay_std`: Horizontal acceleration features.

---

## 4. Fault Tolerance & Reliability Mechanisms
1. **Packet Integrity (CRC-16-CCITT):** Corrupted bytes are immediately dropped before memory allocation or execution.
2. **Missing Packet Tracking:** The coordinator monitors `seq_num` gaps to calculate Packet Delivery Ratio (PDR) per node.
3. **Heartbeat Timeout:** If a node fails to report for $> 6.0\text{ s}$, the Coordinator flags an alert (`node_timeout`) rather than silently assuming the building is safe.
4. **Local Fallback:** If the wireless link drops completely, sensor nodes continue 100 Hz sampling, local Decision Tree classification, and local UART CSV output.

