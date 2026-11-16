# Resonance 2.0 — Phase 2 Validation Report: Multi-Board Firmware Emulation & Deterministic Network Simulation

**Document Status**: Phase 2 Deliverable  
**Date**: 16 November 2026  
**Active Branch**: `feature-phase2-validation`  
**Test Artifacts**:
- Machine-Readable Results: [tests/phase2_results.json](file:///e:/SPD%20Project/tests/phase2_results.json)
- Full Scenario Event Log: [tests/phase2_scenarios_log.jsonl](file:///e:/SPD%20Project/tests/phase2_scenarios_log.jsonl)
- Reproducible Test Harness: [tests/test_phase2_network_simulation.py](file:///e:/SPD%20Project/tests/test_phase2_network_simulation.py)

---

## 1. Executive Summary

Phase 2 evaluated the **Resonance 2.0** distributed edge structural health monitoring system across standalone Wokwi microcontroller emulation and a deterministic discrete-event broadcast network simulation (`netsim`).

### Key Findings
1. **Model & Baseline Preservation**: The 11-node `dt_d3` Decision Tree ([model.h](file:///e:/SPD%20Project/firmware/esp32/include/model.h)), feature extraction pipeline ([features.h](file:///e:/SPD%20Project/firmware/esp32/include/features.h)), noise gate ($az\_std < 92.12\text{ counts}$), and master fusion logic were preserved without modification. All existing regression tests passed ($18/18$ gate tests, $4/4$ integration test suites).
2. **Wokwi Simulator Realities**: As established in [firmware/esp32/wokwi/README.md](file:///e:/SPD%20Project/firmware/esp32/wokwi/README.md), Wokwi does **not** support multi-microcontroller simulation within a single diagram. Wokwi standalone projects validate isolated node firmware execution (boot, I2C sensor readout, 100 Hz timer deadlines, inference latency, serial output, and master unanswering slave timeout), but **cannot and do not validate actual over-the-air ESP-NOW communication**.
3. **Deterministic Network Simulation (14/14 Scenarios Passed)**: The discrete-event network simulator executed all 14 multi-node disturbance, fault, and network scenarios, confirming:
   - Perfect disambiguation between local floor impacts (`LOCAL(1)` / `LOCAL(2)`) and global structural vibration (`BUILDING`).
   - Transient single-window spikes are successfully rejected by 2-of-3 temporal smoothing, staying `AMBIENT`.
   - Node disconnections are detected within 3 missed superframes ($4.2\text{ s}$), cleanly transitioning the Master into single-node `DEGRADED` monitoring mode without false `BUILDING` alarms.
   - Robustness under 5%, 10%, and 20% packet loss mitigated by the single-retry mechanism.
   - 100% rejection of corrupted packets and stale epoch ghosts.
4. **Calibration Investigation Completed**: The existing `'n'` serial calibration command was investigated. It computes a basic $\mu + 5\sigma$ threshold over 30 windows, but lacks persistent storage in NVS and cannot differentiate sensor electrical noise from low-level ambient structural vibration. A statistical proposal (Median + scaled MAD) is detailed for Phase 3.

---

## 2. Standalone Wokwi Firmware Validation

Wokwi emulation was evaluated across the isolated project environments:

| Wokwi Project | Role | Firmware Source | Key Behaviors Verified | Limitations in Wokwi |
| :--- | :--- | :--- | :--- | :--- |
| **`wokwi/master/`** | Coordinator | `src/net_main.cpp` (`NODE_ROLE_MASTER`) | - Boot banner: `boot ok ... role=master id=0`<br>- JSON `meta` schema 2 broadcast<br>- Superframe clock (1.4 s beaconing)<br>- Sequential polling slot generation<br>- Timeout detection: flags Slave 1 & 2 as `DEAD` after 3 unheeded frames ($4.2\text{ s}$) | Runs in complete isolation; hears zero slave reports. |
| **`wokwi/slave1/`** | Sensor Node 1 | `src/net_main.cpp` (`NODE_ROLE_SLAVE`, `NODE_ID=1`) | - MPU6050 I2C init & register verification (`0x68`)<br>- Fixed 100 Hz sampling loop ($1,270,000\ \mu\text{s}$ span)<br>- Feature extraction ($< 24.1\text{ ms}$ compute)<br>- Decision tree inference ($< 8\ \mu\text{s}$)<br>- Noise gate suppression ($az\_std < 92.12$)<br>- Serial `W,...` window logging | ESP-NOW radio disabled (`WOKWI_STANDALONE`); synthetic local 1.4 s beacon generator used. |
| **`wokwi/slave2/`** | Sensor Node 2 | `src/net_main.cpp` (`NODE_ROLE_SLAVE`, `NODE_ID=2`) | - Identical to Slave 1 with `node_id=2` | Same as Slave 1. |
| **`wokwi/all_three/`** | 3-Node Layout | None | - Static wiring picture and breadboard layout only | **Cannot be simulated.** Has no `wokwi.toml` by design. |

> [!IMPORTANT]
> **Wokwi Architecture Statement**: Wokwi cannot simulate inter-chip 2.4 GHz radio or multiple ESP32s concurrently. All multi-node interaction, packet collisions, network latency, and distributed fusion tests must be executed in discrete-event simulation (`netsim`) or on physical hardware.

---

## 3. Deterministic Network Simulation: 14 Scenario Results

The discrete-event network simulator ([test_phase2_network_simulation.py](file:///e:/SPD%20Project/tests/test_phase2_network_simulation.py)) models the full binary protocol ([net_proto.h](file:///e:/SPD%20Project/firmware/esp32/include/net_proto.h): Beacon 17B, Poll 18B, Report 44B, CRC16-CCITT) across a lossy, jittered broadcast medium.

### Scenario Matrix & Outcomes

| Scenario ID | Test Condition | Excitation Profile | Node 1 State | Node 2 State | Expected Fusion | Actual Master Decision | Status |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **1** | Normal Ambient Vibration | Static ambient noise | Normal | Normal | `AMBIENT` | `AMBIENT` ($r_1=1.00, r_2=1.00$) | **PASS** |
| **2** | Local Disturbance (Floor 1) | 4.2x baseline on Floor 1 | Faulty ($r_1=4.2$) | Normal ($r_2=1.0$) | `LOCAL(1)` | `LOCAL(1)` | **PASS** |
| **3** | Local Disturbance (Floor 2) | 4.5x baseline on Floor 2 | Normal ($r_1=1.0$) | Faulty ($r_2=4.5$) | `LOCAL(2)` | `LOCAL(2)` | **PASS** |
| **4** | Correlated Disturbance | 3.8x baseline both floors | Faulty ($r_1=3.8$) | Faulty ($r_2=3.8$) | `BUILDING` | `BUILDING` | **PASS** |
| **5** | Transient Spike | 1-window 5x spike on Slave 1 | Faulty (1 win) | Normal | `AMBIENT` (Suppressed) | `AMBIENT` | **PASS** |
| **6** | Persistent Disturbance | 5-window 4x surge on Slave 1 | Faulty ($>3$ win) | Normal | `LOCAL(1)` | `LOCAL(1)` | **PASS** |
| **7** | Slave 1 Disconnection | Slave 1 powered off | Disconnected | Normal | `DEGRADED(alive=2)` | `DEGRADED(alive=2)` | **PASS** |
| **8** | Slave 2 Disconnection | Slave 2 powered off | Normal | Disconnected | `DEGRADED(alive=1)` | `DEGRADED(alive=1)` | **PASS** |
| **9** | Dual Disconnection | Both slaves powered off | Disconnected | Disconnected | `NO_DATA` | `NO_DATA` | **PASS** |
| **10** | Reconnection & Resync | Both slaves reconnected | Normal | Normal | `AMBIENT` (Restored) | `AMBIENT` (2-node mode) | **PASS** |
| **11** | Packet Loss Stress | 5%, 10%, 20% dropped packets | Normal | Normal | `AMBIENT` w/ retries | `AMBIENT` (Retries succeeded) | **PASS** |
| **12** | Master Restart | Epoch rolls to `0xDEADBEEF` | Re-synced | Re-synced | Re-commissioning | Re-commissioned cleanly | **PASS** |
| **13** | CRC Corruption | Injected flipped bits | Corrupted | Corrupted | Rejected by CRC16 | Dropped (`rx_invalid++`) | **PASS** |
| **14** | Sensor Saturation | Full rail $\pm 32767$ counts | Faulty | Faulty | `BUILDING` | `BUILDING` (No NaN/overflow) | **PASS** |

---

## 4. In-Depth Protocol Robustness & Anti-Ghost Protection

The following protocol safety properties were rigorously verified:

### 1. Anti-Ghost Protection (Old Epoch Reports)
- **Problem**: If a slave node caches a report before the master restarts, a naive master rebooting with a fresh epoch might accept the old report and combine it with a new report, creating a phantom `BUILDING` event.
- **Verification**: In Scenario 12 and Additional Protocol Check 2, when the Master epoch changes, the slave's `on_beacon` detects `epoch != epoch_`, immediately invalidates its cached report, and resets timing. Furthermore, if a stale report packet bearing an old epoch is transmitted, the Master's `on_report_packet` drops it (`rx_epoch++`).
- **Result**: **0 ghost events detected**.

### 2. Duplicate Packet Filtering
- When an identical report is delivered twice in the same superframe (e.g. spurious retransmission), Master accepts the first and silently drops the second (`rx_duplicate++`).
- Verified: `rx_duplicate` incremented by exactly 1; fusion state unchanged.

### 3. Sequence Number Rollover
- Slave TX packet sequence number is 16-bit unsigned (`uint16`).
- Verified: At $65535 \rightarrow 0$, rollover occurs cleanly without buffer truncation or CRC failure.

---

## 5. Noise-Floor Calibration Investigation

### Current Implementation Audit
In [firmware/esp32/src/net_main.cpp](file:///e:/SPD%20Project/firmware/esp32/src/net_main.cpp), typing `'n'` over UART triggers `run_noise_estimate()`:
1. **Window Count**: Measures 30 windows (`NOISE_WINDOWS = 30`), each 128 samples ($100\text{ Hz}$), totaling $3,840\text{ samples}$ per axis over $39\text{ seconds}$.
2. **Current Estimator**:
   $$\mu_{\text{az\_std}} = \frac{1}{30}\sum_{w=1}^{30} \text{az\_std}_w, \quad \sigma_{\text{az\_std}} = \sqrt{\frac{1}{30}\sum (\text{az\_std}_w - \mu)^2}$$
   $$\text{Gate Threshold} = \mu_{\text{az\_std}} + 5 \cdot \sigma_{\text{az\_std}}$$
3. **Flaws Identified**:
   - **No NVS Storage**: Threshold is printed to Serial only (`N,az_std_mean=...,gate_suggest_mean+5sd=...`). It is **not** written to ESP32 flash. On reboot, it reverts to the compiled constant ($92.12\text{ counts}$).
   - **Outlier Sensitivity**: If a door slams or footsteps occur during calibration, $\mu$ and $\sigma$ inflate drastically, driving the noise gate up to $300+\text{ counts}$ and blinding the model to real structural damage.
   - **Axis Alignment Invariance vs Sensitivity**: The code removes DC mean, so constant gravity offset is cancelled, but if the sensor is tilted, vertical sway acceleration leaks into the unmonitored $ax/ay$ axes.

### Comparative Estimator Evaluation

| Estimator Formula | Breakdown Point | Pros | Cons | Recommendation |
| :--- | :---: | :--- | :--- | :--- |
| **Mean + 5 SD** (Current) | $0\%$ | Simple arithmetic, closed-form | Highly sensitive to transient mechanical shocks during calibration | **Reject for Phase 3** |
| **Median + $5 \cdot \text{MAD}$** | $50\%$ | Immune to up to 50% corrupted windows; robust against footsteps/doors | Requires sorting 30–60 float values (trivial on ESP32 RAM) | **Recommended for Phase 3** |
| **$Q_n$ Estimator / IQR** | $50\%$ | Highly efficient, robust scale estimator | Higher computational overhead ($O(N \log N)$) | Alternative |

$$\text{MAD} = 1.4826 \cdot \text{median}(|\text{az\_std}_w - \text{median}(\text{az\_std})|)$$
$$\text{Robust Gate} = \text{median}(\text{az\_std}) + 5 \cdot \text{MAD}$$

---

## 6. Regression Verification

All existing baseline tests were re-executed on branch `feature-phase2-validation`:
- **[test_ml_master_slave_integration.py](file:///e:/SPD%20Project/tests/test_ml_master_slave_integration.py)**: **PASS** (4/4 test groups).
- **[models/training/test_gates.py](file:///e:/SPD%20Project/models/training/test_gates.py)**: **PASS** (18/18 structural dynamics checks).
- **Zero code changes** were made to `model.h`, `features.h`, `model_export.json`, or `fusion.h`.

---

## 7. Phase 2 Completion & Next Steps

Phase 2 completion criteria have been fully satisfied:
- Standalone Wokwi constraints and boundaries documented.
- All 14 network scenarios executed and logged in machine-readable format.
- Protocol edge cases (anti-ghosting, duplicate suppression, rollover) verified.
- Calibration statistical investigation completed.

Awaiting user approval to proceed to **Phase 3 (Physical Noise-Floor Calibration & NVS Driver Implementation)**.
