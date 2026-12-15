# Hardware dashboard

The Hardware dashboard (`status.html`, opened by double-clicking `Hardware dashboard.bat` in the project folder) is for the real boards. It is separate from the simulation dashboard (`dashboard/index.html`), which is unchanged. It shows, on a laptop screen, what the boards are doing right now. On the boards themselves there is only the master's blue LED.

The **Setup** tab under the header opens `setup.html` in a new tab: a simple six-step walkthrough (parts, software, wiring the sensor, loading the firmware, starting up, fixing problems), one step at a time. The longer version is [docs/first_time_setup.md](../../docs/first_time_setup.md). Next to it, three more tabs open the other guide pages (each links to the others from its top bar): **How it works** (the processing pipeline, from a shake to an alarm), **Architecture** (the boards, the radio, the 1.4 s cycle) and **How we built it** (the project timeline).

- **Master**: is its USB output arriving, how long has it been running, which superframe is it on, how many beacons has it sent.
- **Each sensor node**: is the master hearing it (connected / reports late / not answering / not fitted), when its last report came, and what share of polls it answered.
- **Vibration**: each sensor's level on a meter with the noise gate marked, its level compared with its learned normal level, the TinyML autoencoder score, the natural frequency f1, and the decision tree's class.
- **Decisions**: a banner with the master's decision (Calibrating, All quiet, Vibration detected at sensor N, Building-wide vibration, DAMAGE INDICATED). A red ring marks each sensor taking part in an event.
- **Network picture**: animated lines between the master and the sensors, with a dot travelling to the master for each report it receives.
- **Building view**: the model building floor by floor (3 storeys on the prototype, 10 for simulator logs). Each floor sways in proportion to its vibration level and turns green / amber / red. Floors with a sensor show its live level and a pulsing ring during an event; floors without a sensor are **estimated** from the ground and the nearest sensors and drawn hatched.
- **Chart**: the last 2.8 minutes of vibration level per sensor (log scale) against the noise gate.
- **Event list**: sensors dropping out and coming back, events starting and ending, calibration finishing, master restarts, DAMAGE.

## Use it with the boards

1. Flash and power the boards as in [docs/first_time_setup.md](../../docs/first_time_setup.md) (master on USB to the laptop).
   Or just double-click **`Hardware dashboard.bat`** in the project folder: it opens this page in Chrome or Edge.
2. Close the PlatformIO or Arduino serial monitor: only one program can open the COM port.
3. Open `dashboard/status/status.html` in **Google Chrome or Microsoft Edge**. Double-clicking the file works.
4. Click **Connect master (USB)** and pick the master's COM port. Opening the port usually restarts the master (the ESP32 resets when a program opens its port), so the page sees its boot lines and calibration from the start; if not, press the master's EN button. Keep the sensors still for the first 28 s.
5. **Save captured log** downloads everything received, for the report or to replay later.

Firefox and Safari cannot open serial ports; they can still use Replay and Demo.

## Without boards

- **Replay a log file** (or drop the file on the page) plays a saved serial log at 4× speed. `fixtures/master_usb_tapping.txt` and `fixtures/master_usb_ambient.txt` are real captures from the two-board prototype.
- **Demo** plays a scripted story: calibration, a tap at sensor 1, shaking at both sensors, sensor 2 losing power and coming back. It is labelled **DEMO · SYNTHETIC DATA**. `status.html?demo=1` starts it at once.

Replay and Demo load extra files, so if the browser blocks them from `file://`, serve the folder: `python -m http.server 8000` in `dashboard/status`, then open `http://localhost:8000/status.html`.

## What it reads

The master's normal serial output; the firmware is unchanged. The page uses:

| Line | Used for |
|---|---|
| `R,t_ms,slave,...` | each report: vibration level, AE score, f1, flags, tree class; a sensor counts as connected while these keep coming |
| `E,t_ms,slave,ALIVE\|DEAD` and JSON `node` | the master's own verdict on a sensor (DEAD after 3 missed superframes, about 4.2 s) |
| `S,sf=...` | link counters every 20 superframes: polls, retries, reports, missed, giving the delivery percentage |
| JSON `meta`, `sample`, `begin`, `change`, `status`, `damage`, `restart` | the decision, ratios, calibration progress, DAMAGE, restarts |
| `boot ok ... role=`, `SINGLE_SENSOR: only slave N` | which board is plugged in; marks the unused sensor as "not fitted" in the one-sensor build |

Link states, from the master's clock: **connected** if the last report is at most 3 superframes (4.2 s) old, **reports late** up to 6 superframes, **not answering** after that or when the master says DEAD. The master counts as **silent** after 5 s without any line on USB.

## Files

- `status_core.js`: parser and state (no DOM; also runs under Node)
- `status_view.js`: draws the state into the page
- `status_app.js`: data sources (Web Serial, replay, demo) and buttons
- `status_building.js`: the floor-by-floor building view
- `setup.html`: the step-by-step setup guide
- `how-it-works.html`, `architecture.html`, `journey.html`: guide pages on how the system works, how it is put together, and how it was built (shared style in `guide.css`)
- `status_demo.js`: the scripted demo
- `test_status_core.js`: tests on the real captures and edge cases, `node dashboard/status/test_status_core.js`
