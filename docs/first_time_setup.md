# First-time hardware setup

This guide goes from a box of parts to the live **Hardware dashboard** showing the boards talking and the sensor detecting a tap. It is written for the setup we actually run: ESP32 boards and the MPU6050 module (GY-521 / HW-123). For the full 3-storey model, see [prototype_build.md](prototype_build.md) after this guide. For measurements and pass criteria, see [hardware_bringup.md](hardware_bringup.md).

**Time needed:** about 45 minutes the first time, most of it installing software.

---

## 1. What you need

| Item | How many | Notes |
|---|---|---|
| ESP32 DevKit board (ESP32-WROOM-32, "ESP32 DevKit V1" or "NodeMCU ESP-32S") | 2 or 3 | 1 master + 1 or 2 sensor nodes |
| MPU6050 module (GY-521 / HW-123) | 1 per sensor node | Many of these modules carry an MPU6500 chip. That is fine: the firmware detects it |
| Female-to-female jumper wires (or a breadboard and male-to-male wires) | 4 per sensor node | |
| **USB data cables** (micro-USB or USB-C, to match your boards) | 1 at least | A charge-only cable powers the board but the laptop never sees it. Test each cable |
| Laptop with Windows, macOS or Linux | 1 | |
| Optional, for the master: 2 LEDs, two 220 Ω resistors, 1 passive buzzer | | The on-board blue LED is enough to start |
| Soldering iron | | The module's header pins **must be soldered**. A pushed-in header loses contact when touched |

**Which build you will flash:**

| Boards you have | Master | Sensor node(s) |
|---|---|---|
| 2 boards (1 sensor) | `master_proto_1s` | `slave1` |
| 3 boards (2 sensors) | `master_proto` | `slave1` and `slave2` |

---

## 2. Install the software (once)

1. Install **Visual Studio Code**: https://code.visualstudio.com
2. In VS Code open **Extensions** (Ctrl+Shift+X), search for **PlatformIO IDE**, and install it. Restart VS Code when it asks. The first start downloads the ESP32 tools, which takes a few minutes.
3. **USB driver.** Plug a board in. If no new COM port appears in Device Manager under *Ports (COM & LPT)*, install the driver for the USB chip printed next to the board's USB socket:
   - **CP2102**: Silicon Labs CP210x driver
   - **CH340**: WCH CH340 driver
4. Get the project. Either clone it (`git clone https://github.com/rakshitha-manoj/Resonance.git`) or download the ZIP from GitHub and unzip it.
5. In VS Code: **File → Open Folder… → `Resonance/firmware/esp32`**. PlatformIO recognises the project from `platformio.ini`.
6. **Google Chrome or Microsoft Edge** for the dashboard. Firefox and Safari cannot read a USB serial port.

---

## 3. Wire the MPU6050 to the sensor ESP32

Do this with the USB cable **unplugged**.

| MPU6050 pin | ESP32 pin | Wire |
|---|---|---|
| **VCC** | **3V3** (also printed 3.3V) | power |
| **GND** | **GND** | ground |
| **SDA** | **GPIO 21** (printed D21 or G21) | I2C data |
| **SCL** | **GPIO 22** (printed D22 or G22) | I2C clock |
| AD0 | leave unconnected, or GND | keeps the address at 0x68 |
| XDA, XCL, INT | not connected | unused |

```
   MPU6050 (GY-521)               ESP32 DevKit
   ┌───────────────┐            ┌──────────────┐
   │ VCC ──────────┼────────────┼── 3V3        │
   │ GND ──────────┼────────────┼── GND        │
   │ SCL ──────────┼────────────┼── D22        │
   │ SDA ──────────┼────────────┼── D21        │
   │ XDA  XCL  AD0 │  (not      │              │
   │ INT           │  connected)│     [USB]    │
   └───────────────┘            └──────────────┘
```

- **Use 3V3, not VIN or 5V.** The firmware assumes 3.3 V I2C levels.
- **Find the pins by the printed labels**, not by position: board variants put them in different places. On the common 30-pin "ESP32 DevKit V1", 3V3, GND, D21 and D22 are all on the same edge of the board (the edge opposite the EN button).
- **SDA and SCL must not be swapped.** If they are, the board prints `mpu fail who_am_i=0x00` (see section 8).
- **Solder the module's header.** On our bench an unsoldered header made the sensor drop out every time the board was touched.
- **Mounting:** fix the module **rigidly** to the floor it measures (screw or hot-glue). The firmware analyses the module's **Z axis**, the axis through the board. Stand the module up so this axis points along the direction the structure sways. A module lying flat sees almost no sway. On a desk for a first test, lying flat is fine: you will tap the desk.

The **master needs no sensor**. Optional LEDs on the master:

| Part | Master ESP32 pin | Wiring |
|---|---|---|
| Blue LED (heartbeat and events) | GPIO 2 | built in on most boards, nothing to wire |
| Yellow LED (EVENT) | GPIO 26 | D26 → 220 Ω → LED long leg; LED short leg → GND |
| Red LED (DAMAGE) | GPIO 25 | D25 → 220 Ω → LED long leg; LED short leg → GND |
| Passive buzzer | GPIO 27 | buzzer + → D27, buzzer − → GND |

---

## 4. Flash the firmware

Open the **PlatformIO terminal** in VS Code (the terminal icon in the PlatformIO toolbar at the bottom; plain `pio` is not on the normal PATH). Connect **one board at a time**.

**4.1 Find the board's port:**

```
pio device list
```

The ESP32 shows up as something like `COM3` (Windows) or `/dev/ttyUSB0` (Linux). Write it down. Below, replace `COM3` with yours.

**4.2 Optional but recommended: self-test each sensor board.** With the MPU6050 wired:

```
pio run -e selftest -t upload --upload-port COM3
pio device monitor -p COM3 -b 115200
```

It must end with `seq done PASS`. Press Ctrl+C to leave the monitor.

**4.3 Flash the sensor node(s).** With the board that has the MPU6050:

```
pio run -e slave1 -t upload --upload-port COM3
```

For a third board (second sensor), use `-e slave2`.

**4.4 Flash the master** (the board without a sensor):

```
pio run -e master_proto_1s -t upload --upload-port COM3     (2 boards in all)
pio run -e master_proto    -t upload --upload-port COM3     (3 boards in all)
```

**If the upload stops at `Connecting........` or fails with error 0x13:** many of these boards do not enter download mode by themselves. Do this:

1. Press and **hold BOOT**.
2. While holding BOOT, **tap EN** (reset) once.
3. Keep holding BOOT and run the upload command.
4. Release BOOT only when the upload prints `Writing at ...` or finishes.
5. Press **EN** once afterwards to start the new firmware.

**Optional, Wi-Fi and the cloud dashboard:** copy `include/secrets.example.h` to `include/secrets.h` and fill in your Wi-Fi name and password before flashing the master. Without it the master runs fully offline, which is all the Hardware dashboard needs. `secrets.h` is never committed.

---

## 5. Check each board once (serial monitor)

```
pio device monitor -p COM3 -b 115200
```

Opening the monitor restarts the board, so you see it boot. You should see:

**Sensor node (slave 1):**
```
boot ok ... role=slave id=1
config ok chip=MPU6500 dlpf=3 accel=0 gyro=0 adlpf=3 (44.8 Hz)     (chip=MPU6050 on a genuine MPU6050)
scan: locked on channel 1                                           (only once the master is running)
W,1,...                                                             (one line per 1.28 s window)
```

**Master:**
```
boot ok ... role=master id=0
SINGLE_SENSOR: only slave 1 is used ...                             (master_proto_1s only)
annunciator: heartbeat=2 event=26 damage=25 buzzer=27
R,...,1,...                                                         (one line per sensor every 1.4 s, once the sensor is on)
```

**Close the monitor (Ctrl+C) before opening the dashboard.** Only one program can use a COM port at a time.

---

## 6. Start the system (every time)

1. **Power the sensor node(s).** The laptop, a phone charger or a power bank all work: the sensors talk to the master by radio, so they only need power.
2. **Place the sensors and keep them still.** For a desk test, put the sensor board on the desk.
3. **Plug the master into the laptop** with a **data** cable.
4. **Double-click `Hardware dashboard.bat`** in the project folder. It opens the live status page in Chrome or Edge.
5. Click **Connect master (USB)** and choose the master's COM port. Opening the port usually restarts the master (the ESP32 resets when a program opens its port), so it starts fresh. If the banner shows no "Calibrating" phase, press the master's **EN** button once.
6. **Wait without touching anything:**
   - after about **3 s**: the line to Sensor 1 turns green and dots start travelling to the master;
   - for **28 s**: the banner says **Calibrating** while each sensor learns its normal level;
   - then the banner turns **All quiet**;
   - after about **2.5 min**: each sensor shows its natural frequency f1 (on a desk it may not settle: a desk is not a building).
7. **Tap the desk or the model** near the sensor. Within about 3 s the banner turns red, **Vibration detected at sensor 1**, Floor 1 turns red in the building view, and the master's blue LED stays on. Stop tapping and it goes back to **All quiet**.
8. To keep a record, click **Save captured log**. A saved log can be played back later with **Replay a log file**, without the boards.

**What the master's blue LED means** (`master_proto_1s`): a short blink every 1.4 s means alive; solid means a vibration event; fast blinking means DAMAGE.

---

## 7. Where the dashboard gets its data

The dashboard reads exactly what the master prints on USB: no extra firmware, and no internet needed. Everything it shows, and how it decides "connected", "late" or "not answering", is described in [dashboard/status/README.md](../dashboard/status/README.md).

---

## 8. If something does not work

| What you see | Likely cause | Fix |
|---|---|---|
| No COM port appears | Charge-only cable, or no USB driver | Try another cable; install the CP210x or CH340 driver (section 2) |
| Upload stuck at `Connecting...` / error 0x13 | Board not in download mode | Hold BOOT, tap EN, keep holding BOOT during the upload (section 4) |
| `mpu fail who_am_i=0x00` on the sensor node | No I2C contact: SDA/SCL swapped, a loose wire, or an unsoldered header | Check the four wires against section 3; solder the header; press EN to retry |
| The sensor module's LED is off | No power to the module | The 3V3 or GND wire came loose |
| `ae_ratio` stuck at exactly 1.000 in the slave's `W` lines | The sensor returns no signal | Same as `mpu fail`: check the contact |
| Dashboard: "port busy" | Another program has the port open | Close the PlatformIO / Arduino serial monitor and retry |
| Dashboard: Sensor 2 "not answering" with 2 boards | Expected with `master_proto` and one sensor | Flash the master with `master_proto_1s`: Sensor 2 then shows "not fitted" |
| Dashboard: a sensor stays "not answering" | The sensor board has no power, or a different firmware | Check its power; re-flash it with `slave1`/`slave2`; it must print `scan: locked on channel 1` |
| Dashboard: "Master is silent" | USB cable pulled, or the master is resetting | Re-plug the cable and click Connect master (USB) again |
| DAMAGE alarm on a desk | f1 drifting on a desk (it happened in our tests: an 11 % "drop") | Expected off a real structure: the damage detector needs a building that sways. Restart the master to clear it |
| Banner stays "Calibrating" | Sensor moved during the first 28 s | Keep everything still; press the master's EN button to restart it |

---

## 9. Without any boards

Double-click `Hardware dashboard.bat` and click **Demo** (a labelled synthetic run), or **Replay a log file** and pick `dashboard/status/fixtures/master_usb_tapping.txt` (a real capture from our boards).
