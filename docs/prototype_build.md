# Hardware prototype: build sheet

This sheet builds a small 3-storey model building and puts the real system on it: two ESP32 + MPU6050 sensor nodes and one ESP32 master. It uses one material for the columns and plywood for the floors, joined with wood screws. You don't need brackets, a motor, or any soldering beyond plugging in jumper wires.

"Damage" is made by removing two screws, and undone by putting them back.

The firmware on `master` already supports this model, so no code changes are needed. The only new piece is the `master_proto` build setting.

---

## 1. What you are building

```
   top view of every floor                 side view (sway direction = left/right)

   300 mm                                   ┌───────────────┐ floor 3  ◄ sensor node 2
 ┌──────────────────────┐                   │               │
 │ ▌                  ▌ │ ← column (bar)    │               │ 300 mm
 │                      │   screwed to      ├───────────────┤ floor 2
 │      200 mm          │   the long edge   │               │
 │                      │                   │               │ 300 mm
 │ ▌                  ▌ │                   ├───────────────┤ floor 1  ◄ sensor node 1
 └──────────────────────┘                   │               │
   ▌ = 25 × 3 mm aluminium bar,             │               │ 300 mm
       flat face against the plywood edge   ┝━━━━━━━━━━━━━━━┥ base block on the base board
                                           ═══════════════════ base board, clamped to the table
                                            master ESP32 + LEDs + buzzer next to the model
```

- **Floors:** 3 floors plus 1 base block, each made of **18 mm plywood, 300 × 200 mm**.
- **Columns:** **4 continuous aluminium flat bars, 25 × 3 mm**, one near each end of the two long (300 mm) edges. Each bar is screwed to the edge of every plate. The bar's thin side faces outward, so the model sways easily **across the 200 mm direction**: the sway direction.
- **Storey height:** 300 mm clear between plates.

### What the physics predicts

These figures come from the shear-building formula, for 25 × 3 mm aluminium, 300 mm storeys and about 0.85 kg per floor (plywood plus electronics):

| | Value |
|---|---|
| First natural frequency f1 | **about 6.4 Hz** (about 4.9 Hz if the screw joints are softer than ideal). The firmware searches 3-12 Hz, so both are fine |
| Second natural frequency f2 | about 18 Hz |

| Damage (remove one of the 4 columns in a storey) | f1 drop | DAMAGE alarm (threshold 2 %)? |
|---|---|---|
| Storey 1 (base to floor 1) | 8.1 % | **yes** |
| Storey 2 | 5.4 % | **yes** |
| Storey 3 (floor 2 to floor 3) | 1.8 % | **no**: top-storey damage barely changes f1 (real physics; say this in the demo) |

> Do **not** use 2 mm bars. They give about 3.5 Hz, at the edge of the firmware's frequency band.

---

## 2. Shopping and cut list (approximate prices)

| Item | Quantity | Cut to | Approx. ₹ |
|---|---|---|---|
| ESP32 DevKit v1 | 3 | — | from your mentor |
| MPU6050 module (GY-521) | 2 | — | 150 each |
| Aluminium flat bar **25 × 3 mm** | 4 m | **4 pieces of 1000 mm** | 300-450 |
| Plywood **18 mm** | about 0.3 m² | **4 plates of 300 × 200 mm** (3 floors + base block) | 300-500 |
| Plywood or MDF base board, 18 mm | 1 | **450 × 350 mm** | 150 |
| Wood screws, 4 × 25 mm (flat or pan head) | about 40 | — | 100 |
| Wood screws, 4 × 40 mm (base block to base board) | 4 | — | — |
| Small wooden blocks for the sensors, about 30 × 30 × 20 mm | 2 | — | scrap |
| USB power banks (any small 5000 mAh) | 2 | — | 500-800 each, or 2 long USB cables |
| USB cables (micro-USB or USB-C, whatever your ESP32s use) | 3 | — | — |
| Jumper wires, female-female | about 15 | — | 100 |
| Red LED, yellow LED, two 220 Ω resistors, passive buzzer | 1 each | — | 50 |
| Mini breadboard (for the master's LEDs) | 1 | — | 60 |
| Two C-clamps (to hold the base board to the table) | 2 | — | 200 |
| Table fan (for continuous "wind" vibration) | 1 | — | any |
| **Total (without ESP32s)** | | | **about ₹2,500-3,500** |

**Tools:** hacksaw, drill (3.5 mm for metal, 3 mm pilot for wood), file or sandpaper (deburr the aluminium edges, they are sharp), screwdriver, ruler, marker.

---

## 3. Drilling template

### The 4 aluminium bars (1000 mm each)
Mark holes **on the centre line of the 25 mm face** at these distances from the **bottom** end:

| Joint | Holes at (mm from bottom) |
|---|---|
| Base block (18 mm) | 6, 12 |
| Floor 1 | 324, 330 (plate spans 318-336) |
| Floor 2 | 642, 648 (plate spans 636-654) |
| Floor 3 | 960, 966 (plate spans 954-972) |

- Drill each hole **3.5 mm**. Two screws per joint, one above the other, both into the 18 mm plywood edge.
- Each floor plate's 18 mm edge sits between its two holes.
- The 28 mm left above floor 3 can be cut off or left on.
- Drill all four bars **together, clamped as a stack**, so the holes line up.

### The plates (300 × 200 × 18 mm)
- On each **long edge**, mark two column positions **20 mm in from each end** (centre of the bar at 32.5 mm from the end).
- Pre-drill **3 mm pilot holes** into the plywood edge at the positions where the bar holes sit, so the plywood doesn't split.

---

## 4. Assembly

1. **Base:** screw the base block (300 × 200) to the centre of the base board from below with the 4 × 40 mm screws.
2. **Columns:** screw the 4 bars to the long edges of the base block (bottom holes). Keep the bars vertical; check with a set square.
3. **Floors:** screw floor 1, then floor 2, then floor 3 onto the bars at the marked holes. Keep each plate level.
4. **Tighten** every screw firmly. Loose joints lower the frequency and make it drift.
5. **Clamp** the base board to a sturdy table with the two C-clamps.
6. **First check (2 minutes):** push the top floor sideways about 5 mm and let go. It should vibrate visibly back and forth and die out in a few seconds. Optionally, put a phone with a vibration-spectrum app (for example phyphox) on floor 3 and tap the frame. The main peak should be around **5-7 Hz**.

---

## 5. Electronics

### Sensor nodes (on floor 1 = slave 1, and on floor 3 = slave 2)

| MPU6050 pin | ESP32 pin |
|---|---|
| VCC | 3V3 |
| GND | GND |
| SDA | D21 |
| SCL | D22 |

**Mounting (important):**
- Screw a small wooden block to the floor plate and screw the MPU6050 board **to the side of the block**, so the board stands **vertically**.
- Turn it so its **Z axis (the arrow printed on the board, or the axis perpendicular to the board) points along the sway direction**, across the 200 mm side.
- The firmware analyses the Z axis. A board lying flat would point Z up and see almost no sway.
- Mount the sensor **rigidly**. A wobbly sensor measures its own wobble.
- The ESP32 and the power bank can sit on the same plate with double-sided foam tape. Keep the cables short and taped down.
- **Power:** a USB power bank on each sensor floor, or long USB cables to a phone charger. A cable that tugs on the model changes its vibration, so let it hang loosely.

### Master (next to the model, USB to the laptop)

| Part | ESP32 pin | Connection |
|---|---|---|
| Red LED (DAMAGE) | D25 | D25 → 220 Ω → LED long leg; LED short leg → GND |
| Yellow LED (EVENT) | D26 | the same, with the second 220 Ω |
| Passive buzzer | D27 | buzzer + → D27, buzzer − → GND |
| Blue on-board LED (heartbeat) | D2 | built in, nothing to wire |

---

## 6. Firmware: flash the three boards

Open the folder `firmware/esp32` in VS Code (PlatformIO extension). Use the PlatformIO terminal.

1. **Wi-Fi for the master:** copy `include/secrets.example.h` to `include/secrets.h` and put your Wi-Fi name and password in it. Use a phone hotspot if the college Wi-Fi asks for a login page. Optionally set your own `MQTT_SITE`. `secrets.h` is never committed.
2. **Self-test each sensor board first:** connect a board with its MPU6050 wired up, then run
   ```
   pio run -e selftest -t upload
   pio device monitor
   ```
   It must end with `seq done PASS`. It also prints the per-window compute times; the `pipeline us ... FITS` line is the first real-chip timing.
3. **Flash the roles:**
   ```
   pio run -e slave1 -t upload          (board on floor 1)
   pio run -e slave2 -t upload          (board on floor 3)
   pio run -e master_proto -t upload    (master, next to the model)
   ```
4. **Watch the master** with `pio device monitor`. You should see the boot lines, `annunciator: heartbeat=2 event=26 damage=25 buzzer=27`, Wi-Fi and MQTT connected, then one `R,` line per sensor every 1.4 s.

---

## 7. Commissioning: the first 3 minutes after power-on

- **Keep the model in "normal" conditions:** switch the fan on at low speed, pointed at the model ("wind"), and don't touch it.
  - The first **28 s** calibrate each sensor's normal vibration level and its TinyML model.
  - By about **2.5 min** each sensor has measured the building's natural frequency f1. Its commissioned value appears in the dashboard's f1 chart.
- **Why the fan:** the natural-frequency tracker needs the model to vibrate a little all the time. In a real building, wind and traffic do this. The fan plays that role. Without it the model is too still to measure.
- Then run the measurements from `docs/hardware_bringup.md`. The most important is the slave's `n` (noise) command, which gives the real noise-gate value (`NOISE_GATE_OVERRIDE`).

---

## 8. The demo

Open the dashboard (`dashboard/index.html` → MQTT live, broker `ws://broker.hivemq.com:8000/mqtt`, your site). Optionally use the phone view (`tools/serve_dashboard.py` → Phone view → QR).

| Do this | Expected |
|---|---|
| Fan on, hands off | **Normal**. f1 tracked, blue LED pulsing |
| Tap floor 1 with a pen | **LOCAL event, sensor 1**. Yellow LED, short beep |
| Tap or knock the base board / table | **BUILDING**-wide event |
| Remove the 2 screws of one column at the **base** (storey 1), wait about 1 min | **DAMAGE** alarm. f1 drops about 8 %; red LED blinking, 3 beeps, dashboard banner |
| Put the screws back | DAMAGE clears after about 1 min |
| Remove one column's screws at **floor 3** (storey 3) | **No alarm**: f1 drops only about 2 %. Top-storey damage is hard to see; explain the physics |
| Unplug sensor 2's power bank | Sensor 2 **DEAD** after about 4 s; the system keeps running on sensor 1 |

---

## 9. A simple 5-day plan

| Day | Do |
|---|---|
| 1 | Buy the parts, cut the bars and plates, drill (section 3) |
| 2 | Assemble and clamp (section 4), do the push and tap check |
| 3 | Wire the boards (section 5) and run the self-test on each sensor board (section 6.2) |
| 4 | Mount the sensors, flash the roles, commission (section 7), take the bring-up measurements, set the noise gate |
| 5 | Rehearse the demo (section 8), record a backup video |

## Things that are only known after building it
- **The measured f1.** If it is outside 3-12 Hz: shorter storeys raise f1; adding mass lowers it.
- **Real sensor noise:** sets the noise gate.
- **How well the TinyML model (trained on simulated vibration) transfers to the real frame.** If it raises events in quiet conditions, the noise gate and thresholds need adjusting (`docs/hardware_bringup.md`).
- **Real radio packet loss** between the floors and the master.
