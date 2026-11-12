# Resonance 2.0: Hardware Setup & Sensor Integration Guide

## 1. Overview
Resonance 2.0 supports two sensor configurations via a unified Hardware Abstraction Layer (`SensorInterface`):
1. **MPU6050 (Baseline Configuration):** Low-cost 6-axis consumer IMU (I2C interface).
2. **ADXL355 (Precision Configuration):** 20-bit low-noise seismic-grade MEMS accelerometer (SPI interface).

---

## 2. Wiring & Pinout Configurations

### 2.1 ADXL355 (Precision SPI Interface)
The ADXL355 communicates over high-speed SPI (Mode 0, up to 10 MHz). On the standard ESP32-WROOM-32 DevKit:

| ADXL355 Pin (Pmod / Breakout) | ESP32 GPIO | Function | Electrical Rating |
| :--- | :--- | :--- | :--- |
| **VDD / VDDIO** | **3V3** | Power Supply | **3.3V ONLY (Max 3.6V)** — Do NOT connect to 5V! |
| **GND** | **GND** | Ground | Common Ground Reference |
| **CS (Chip Select)** | **GPIO 5** | SPI Slave Select | Active LOW, 3.3V logic |
| **SCLK / SCK** | **GPIO 18** | SPI Master Clock | 4 MHz – 10 MHz |
| **MISO / SDO** | **GPIO 19** | Master In Slave Out | Sensor Data to ESP32 |
| **MOSI / SDI** | **GPIO 23** | Master Out Slave In | ESP32 Command to Sensor |
| **INT1 / DRDY (Optional)** | **GPIO 4** | Data Ready Interrupt | Active HIGH edge |

> [!CAUTION]
> The ADXL355 absolute maximum rating on any pin is 3.6V. Supplying 5V directly to VDD or SPI pins will permanently destroy the MEMS sensor.

---

### 2.2 MPU6050 (Baseline I2C Interface)
Retained for educational demonstrations, budget prototypes, and backward compatibility:

| MPU6050 (GY-521) Pin | ESP32 GPIO | Function | Electrical Rating |
| :--- | :--- | :--- | :--- |
| **VCC** | **3V3 or 5V** | Power Supply | GY-521 includes an on-board 3.3V regulator |
| **GND** | **GND** | Ground | Common Ground Reference |
| **SDA** | **GPIO 21** | I2C Serial Data | 3.3V with 4.7kΩ pull-up |
| **SCL** | **GPIO 22** | I2C Serial Clock | 400 kHz Fast-Mode |
| **AD0** | **GND** | I2C Address Select | Sets I2C address to `0x68` (VCC sets `0x69`) |

---

## 3. Rigid Mechanical Mounting Requirements

Structural vibration signals are easily corrupted or attenuated by improper mounting:
1. **Never use compliant tape (e.g. foam or rubber double-sided tape):** Compliant materials act as low-pass mechanical filters, introducing spurious resonances below 30 Hz.
2. **Mounting Plate / Block:** Mount the sensor PCB rigidly onto a CNC-machined aluminum mounting cube or steel plate using M2/M2.5 machine screws.
3. **Coupling to Structure:**
   * **Temporary Testing:** Use high-stiffness microcrystalline petrochemical wax or cyanoacrylate (superglue) with debonding solvent.
   * **Permanent Civil Monitoring:** Fasten via stainless steel expansion anchors or two-part industrial structural epoxy.
4. **Orientation Alignment:** Ensure the Z-axis is perpendicular to the floor plane (parallel to gravity) and X/Y axes align with the primary structural axes of the building (longitudinal and transverse).

---

## 4. Tumble Calibration Procedure

To remove DC zero-g offset drift before deploying multi-node modal analysis:
1. Rigidly affix the sensor block to an orthogonal 6-sided calibration cube.
2. Place the block on a verified granite precision surface plate.
3. Run the automated calibration utility:
   ```bash
   python sensors/calibration/evaluate_sensors.py
   ```
4. Record 1,000 samples for each face ($+X, -X, +Y, -Y, +Z, -Z$).
5. Compute offset $b_i$ and scale factor $S_i$ using:
   $$b_i = \frac{A_{+1g} + A_{-1g}}{2}, \quad S_i = \frac{A_{+1g} - A_{-1g}}{2}$$
6. Write calibration parameters into the node configuration.

