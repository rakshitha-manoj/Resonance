# Prototype with 3 ESP32 boards and no accelerometer

Two boards pretend to be sensors on floors 5 and 10. They read **simulated vibration stored in their own flash memory**. The third board (the master) collects their results by radio and sends them to the website.

## What is real and what is simulated

| Real (runs on the boards) | Simulated |
|---|---|
| ESP-NOW radio between the 3 boards | The vibration numbers (`demo_traces.bin`, copied into flash) |
| 100 Hz sample timing | The building: its floors, shaking and damage |
| TinyML autoencoder, FFT, natural frequency | The extra shake added by the BOOT button |
| Alarm decisions, lost-board detection | |

Say this at the start of the demo. The website also shows a "SIMULATED VIBRATION" banner.

## You need

- 3 ESP32 DevKit v1 boards and at least one USB **data** cable (some cables only charge)
- USB power for the other two boards: charger, power bank or laptop port
- Chrome or Edge
- Optional on the master: yellow LED on D26, red LED on D25 (each with a 220 ohm resistor to GND), passive buzzer on D27. You can skip all of these.

Label the boards **M**, **S1** and **S2** with tape.

## Step 1: flash the boards, one at a time

Open PowerShell. The first two lines are needed in every new window:

```powershell
cd "E:\SPD Project\firmware\esp32"
```
```powershell
$env:PLATFORMIO_CORE_DIR = "E:\platformio"
```

(On another computer, skip the second line and use that computer's own `pio`.)

Plug in **only S1**, then:
```powershell
..\..\.venv\Scripts\pio.exe run -e slave1_sim -t upload
```
Unplug it. Plug in **only S2**:
```powershell
..\..\.venv\Scripts\pio.exe run -e slave2_sim -t upload
```
Unplug it. Plug in **only M**:
```powershell
..\..\.venv\Scripts\pio.exe run -e master_sim -t upload
```

- **No COM port found?** Try another cable first. Then install the USB driver for the chip printed on the board: CP2102 or CH340.
- **Stuck at "Connecting..."?** Hold BOOT until the upload starts.

## Step 2: check it

Power S1 and S2 from anything. Keep M on the laptop:
```powershell
..\..\.venv\Scripts\pio.exe device monitor -b 115200
```
Press **EN** on M. You should see lines starting `R,` for both boards (the second number after `R,` is 1 or 2) every 1.4 seconds, and M's blue LED blinking. **Close the monitor with Ctrl+C**: only one program can use the port.

## Step 3: connect the website

1. Open `dashboard/index.html` in Chrome or Edge.
2. Click **Connect to master (USB)** and pick the board's COM port.
3. Press **EN** on M once. This restarts the story from 0:00 and shows the banner.

For the cleanest start: power S1 and S2, connect the website, then press EN on S1, S2 and finally M.

## Step 4: the story that plays by itself

One lap is 7.5 minutes, then it repeats. Times start when M restarts.

| Time | You see |
|---|---|
| 0:00 - 0:28 | Learning what "normal" is |
| about 2:10 | The building's natural frequency is known (about 7 Hz) |
| 2:50 | Hit on floor 5: **LOCAL** event |
| 3:27 | Whole building shakes: **BUILDING** event |
| 3:58 | Odd vibration on floor 10, caught only by the TinyML model |
| 4:29 | Hidden damage starts (30 % weaker storey 1) |
| 5:29 | **DAMAGE** alarm: red banner, red LED, buzzer |
| 7:28 | The lap restarts with a healthy building; the alarm clears soon after |

## Step 5: things you do live

| Do this | Result |
|---|---|
| Hold **BOOT on S1** for 4-5 s | LOCAL event, floor 5 |
| Hold **BOOT on S2** for 4-5 s | LOCAL event, floor 10 |
| Hold **both** together for 4-5 s | BUILDING event |
| Unplug S2 | S2 shows DEAD after about 4-7 s; the system carries on with S1 |
| Plug S2 back in | S2 is ALIVE again and relearns: 28 s for shaking, about 2 min for frequency |

- Best time for BOOT: **2:20 to 2:45**, when the story is quiet.
- BOOT does nothing for a board's first 28 s, and never causes a DAMAGE alarm by itself.
- **Do not hold BOOT while plugging in or pressing EN**: the board then waits for flashing.
- Do the unplug test **before 4:29**. A board that relearns on a damaged building thinks damage is normal.

## Optional: no laptop cable on the master

1. Copy `firmware/esp32/include/secrets.example.h` to `secrets.h` (same folder). Put in your **2.4 GHz** Wi-Fi name and password, and your own `MQTT_SITE`.
2. Flash M with `-e master_sim_mqtt` instead of `-e master_sim`.
3. On the dashboard: enter the same site id, then **MQTT live: connect**.

S1 and S2 find the Wi-Fi channel by themselves (allow 30 s). Anyone who knows the site id can read this public demo data.

Or keep M on USB and let the laptop send the data (close the website's USB connection first; replace COM5 and the site id):
```powershell
cd "E:\SPD Project"
```
```powershell
.venv\Scripts\python.exe tools\sim_publisher.py --serial COM5 --site rsn-0123abcd --transport websockets --port 8000
```
Then use Phone view, `docs/demo_runbook.md` section (g).

## Optional: DAMAGE on demand

`tools/twin_server.py` gives you damage buttons (`docs/demo_runbook.md` section (f)). It runs on the laptop, not on the boards, so say so. It needs `pip install -r requirements.txt` and the `netsim` program.

## When the accelerometers arrive

Wire them as in `docs/hardware_bringup.md`, then flash `slave1`, `slave2` and `master_proto` instead. The real-sensor code is unchanged.

## Limits

- What the boards learn (baselines) is in RAM, so it is lost at power-off. The simulated vibration is in flash, so it stays.
- The story is hand-picked. It does not show real-world accuracy.
