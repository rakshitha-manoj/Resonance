/* Resonance live status: parser and state for the master's USB serial output.
 *
 * The master (src/net_main.cpp, role=master) prints, on one serial port at 115200 baud:
 *   R,t_ms,slave,sf,window,raw,state,flags,std_az,kurt_az,dom_az,std_gx,dom_gx,ae_ratio,f1_est,f1_drop   one per received report
 *   E,t_ms,slave,ALIVE|DEAD                                                                             slave health changes
 *   S,sf=..,epoch=..,beacons=..,skipped=..,polls=a/b,retries=a/b,reports=a/b,missed=a/b,alive=a/b      link counters, every 20 superframes
 *   {"type":"meta|restart|sample|begin|change|status|node|damage",...}                                  fusion decisions (JSON lines)
 *   boot text: "boot ok ... role=master id=0", "SINGLE_SENSOR: only slave 1 is used ...", "annunciator: ..."
 *
 * Everything here is plain JavaScript with no DOM access, so the same file runs in the page and under Node for the tests.
 * Times: device time (ms on the master's clock) comes from the lines themselves; wall time (ms) is passed in by the caller,
 * so a replayed log behaves like a live one.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.ResonanceStatus = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    var SUPERFRAME_MS = 1400;
    var LINK_OK_MS = 3 * SUPERFRAME_MS;     // a report within 3 superframes: link is up
    var LINK_LATE_MS = 6 * SUPERFRAME_MS;   // the master declares DEAD after 3 missed superframes; we show "late" until 6
    var MASTER_QUIET_MS = 5000;             // no line at all from the master for this long: USB link is quiet
    var HISTORY = 120;                      // samples kept per slave for the chart (about 2.8 min)
    var MAX_EVENTS = 200;
    var DEFAULT_GATE = 92.12;               // tiers.h NOISE_GATE_COUNTS (the meta line carries the real value)
    var CLASS_NAMES = ["normal", "abnormal", "faulty"];   // decision tree classes (include/model.h)

    function num(s) {
        if (s === undefined || s === null) return null;
        var v = parseFloat(s);
        return isFinite(v) ? v : null;
    }

    function newSlave(id) {
        return {
            id: id,
            used: true,            // false in a SINGLE_SENSOR build for the slave that is not fitted
            alive: null,           // master's view: true ALIVE, false DEAD, null not known yet
            lastReportDev: null,   // device ms of the last R line
            lastReportWall: null,
            reports: 0,            // R lines seen since the page connected
            sf: null, window: null,
            raw: null, state: null, flags: 0,
            std: null, kurt: null, dom: null, stdGx: null, domGx: null,
            ae: null, f1: null, drop: null,
            ratio: null,           // r1 / r2 from the fusion sample line (std / commissioned baseline)
            commissionN: null,
            base: null,            // learned normal vibration level (counts), from base1 / base2 in begin / change / status lines
            ageSf: null,           // superframes since the last report, from the sample line (used when no R lines arrive)
            detecting: false,      // this sensor is part of the current LOCAL / BUILDING event
            history: []            // {dev, std, ae, ratio}
        };
    }

    function createState() {
        return {
            lines: 0, ignored: 0, malformed: 0,
            firstWall: null, lastWall: null, devNow: null,
            boot: { seen: false, role: null, id: null, chip: null, singleSensor: null, built: null },
            meta: { T: null, T_ae: null, gate: null, floors: null, commissionWindows: null, source: null },
            master: {
                sf: null, epoch: null, beacons: null, skipped: null,
                polls: [null, null], retries: [null, null], reports: [null, null], missed: [null, null], alive: [null, null],
                statsWall: null, restarts: 0
            },
            fusion: { cls: null, slave: 0, degradedAlive: null, closed: null, events: null, dmg: 0, sfDev: null },
            damage: { active: false, drop: null, f1: null, f1_0: null },
            slaves: { 1: newSlave(1), 2: newSlave(2) },
            events: []
        };
    }

    function pushEvent(st, wall, level, text) {
        st.events.unshift({ wall: wall, dev: st.devNow, level: level, text: text });
        if (st.events.length > MAX_EVENTS) st.events.length = MAX_EVENTS;
    }

    function advanceDev(st, ms) {
        if (ms === null || !isFinite(ms)) return;
        if (st.devNow === null || ms > st.devNow) st.devNow = ms;
    }

    function setAlive(st, id, alive, wall, why) {
        var s = st.slaves[id];
        if (!s) return;
        if (s.alive === alive) return;
        var before = s.alive;
        s.alive = alive;
        if (before === null && alive) return;   // first sighting is not news
        if (!s.used && !alive) return;          // the unfitted sensor of a one-sensor build is expected to be DEAD
        var text = before === null ? " is not answering the master"
            : alive ? " is talking to the master again" : " stopped answering the master";
        pushEvent(st, wall, alive ? "ok" : before === null ? "warn" : "bad", "Sensor " + id + text + (why ? " (" + why + ")" : ""));
    }

    function onReport(st, p, wall) {
        // R,t_ms,slave,sf,window,raw,state,flags,std_az,kurt_az,dom_az,std_gx,dom_gx,ae_ratio,f1_est,f1_drop
        if (p.length < 16) { st.malformed++; return; }
        var id = parseInt(p[2], 10);
        var s = st.slaves[id];
        if (!s) { st.malformed++; return; }
        var t = num(p[1]);
        advanceDev(st, t);
        s.lastReportDev = t;
        s.lastReportWall = wall;
        s.reports++;
        s.sf = parseInt(p[3], 10);
        s.window = parseInt(p[4], 10);
        s.raw = parseInt(p[5], 10);
        s.state = parseInt(p[6], 10);
        s.flags = parseInt(p[7], 10) || 0;
        s.std = num(p[8]); s.kurt = num(p[9]); s.dom = num(p[10]); s.stdGx = num(p[11]); s.domGx = num(p[12]);
        s.ae = (s.flags & 4) ? num(p[13]) : null;
        s.f1 = (s.flags & 8) ? num(p[14]) : null;
        s.drop = ((s.flags & 8) && (s.flags & 16)) ? num(p[15]) : null;
        if (!s.used) { s.used = true; }
        if (s.alive !== true) setAlive(st, id, true, wall, "report received");
        s.history.push({ dev: t, std: s.std, ae: s.ae, ratio: null });
        if (s.history.length > HISTORY) s.history.shift();
    }

    function onHealth(st, p, wall) {
        if (p.length < 4) { st.malformed++; return; }
        advanceDev(st, num(p[1]));
        setAlive(st, parseInt(p[2], 10), p[3] === "ALIVE", wall, "master health check");
    }

    function pair(v) {
        var m = /^(-?\d+)\/(-?\d+)$/.exec(v || "");
        return m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : [null, null];
    }

    function onStats(st, line, wall) {
        if (!/^S,sf=/.test(line)) { st.ignored++; return; }   // the other S lines are diagnostics the page does not need
        var kv = {};
        line.slice(2).split(",").forEach(function (f) {
            var i = f.indexOf("=");
            if (i > 0) kv[f.slice(0, i)] = f.slice(i + 1);
        });
        var m = st.master;
        m.sf = parseInt(kv.sf, 10);
        m.epoch = kv.epoch || null;
        m.beacons = parseInt(kv.beacons, 10);
        m.skipped = parseInt(kv.skipped, 10);
        m.polls = pair(kv.polls); m.retries = pair(kv.retries); m.reports = pair(kv.reports); m.missed = pair(kv.missed);
        var a = pair(kv.alive);
        m.alive = [a[0] === null ? null : a[0] > 0, a[1] === null ? null : a[1] > 0];
        m.statsWall = wall;
    }

    function onJson(st, line, wall) {
        var o;
        try { o = JSON.parse(line); } catch (e) { st.malformed++; return; }
        if (!o || typeof o.type !== "string") { st.malformed++; return; }
        if (typeof o.t_us === "number") advanceDev(st, o.t_us / 1000);
        var f = st.fusion;
        switch (o.type) {
        case "meta":
            st.meta.T = o.T; st.meta.T_ae = o.T_ae; st.meta.gate = o.gate; st.meta.floors = o.floors || null;
            st.meta.commissionWindows = o.commission_windows; st.meta.source = o.source || null;
            if (o.epoch !== undefined) st.master.epoch = (o.epoch >>> 0).toString(16);
            break;
        case "restart":
            st.master.restarts++;
            pushEvent(st, wall, "warn", "Master restarted (new run)");
            break;
        case "sample":
        case "begin":
        case "change":
        case "status":
            var prev = f.cls, prevSlave = f.slave;
            f.cls = o["class"]; f.slave = o.slave || 0; f.degradedAlive = o.degraded_alive;
            f.closed = o.closed; f.sfDev = o.sf;
            if (o.events !== undefined) f.events = o.events;
            if (o.dmg !== undefined) f.dmg = o.dmg;
            [1, 2].forEach(function (id) {
                var s = st.slaves[id];
                s.ratio = o["r" + id] === undefined ? s.ratio : o["r" + id];
                if (Array.isArray(o.commission_n)) s.commissionN = o.commission_n[id - 1];
                if (Array.isArray(o.age)) s.ageSf = o.age[id - 1];
                if (typeof o["base" + id] === "number" && o["base" + id] > 0) s.base = o["base" + id];
                if (Array.isArray(o.alive) && o.alive[id - 1] !== undefined && o.alive[id - 1] !== null)
                    setAlive(st, id, !!o.alive[id - 1], wall, null);
                s.detecting = f.cls === "BUILDING" ? !!(o.alive ? o.alive[id - 1] : true) : (f.cls === "LOCAL" && f.slave === id);
                var h = s.history[s.history.length - 1];
                if (h && h.ratio === null && o["r" + id] !== undefined) h.ratio = o["r" + id];
            });
            var firstSeenEvent = prev === null && (f.cls === "LOCAL" || f.cls === "BUILDING");   // page connected mid-event
            if (o.type === "begin" || firstSeenEvent || (o.type !== "status" && prev !== null && (prev !== f.cls || prevSlave !== f.slave))) {
                if (f.cls === "LOCAL") pushEvent(st, wall, "alert", "Vibration detected at sensor " + f.slave + " (LOCAL event)");
                else if (f.cls === "BUILDING") pushEvent(st, wall, "alert", "Vibration detected at both sensors (BUILDING event)");
                else if (f.cls === "AMBIENT" && (prev === "LOCAL" || prev === "BUILDING")) pushEvent(st, wall, "ok", "Vibration stopped, back to AMBIENT");
                else if (f.cls === "AMBIENT" && prev === "COMMISSIONING") pushEvent(st, wall, "ok", "Calibration finished, monitoring started");
            }
            break;
        case "node":
            setAlive(st, o.slave, o.state === "ALIVE", wall, "master health check");
            break;
        case "damage":
            var d = st.damage;
            d.active = o.state === "BEGIN";
            d.drop = o.drop; d.f1 = o.f1 || null; d.f1_0 = o.f1_0 || null;
            pushEvent(st, wall, d.active ? "bad" : "ok", d.active
                ? "DAMAGE indicated: natural frequency down " + (100 * o.drop).toFixed(1) + " %"
                : "Damage alarm cleared");
            break;
        default:
            st.ignored++;
        }
    }

    function onText(st, line, wall) {
        var m;
        if ((m = /^boot ok (.*) role=(\w+) id=(\d+)/.exec(line))) {
            st.boot.seen = true; st.boot.built = m[1]; st.boot.role = m[2]; st.boot.id = parseInt(m[3], 10);
            pushEvent(st, wall, "info", "Board booted as " + m[2] + " (id " + m[3] + ")");
            if (m[2] !== "master") pushEvent(st, wall, "warn", "This board is a " + m[2] + ", not the master: plug the master's USB in instead");
        } else if ((m = /^SINGLE_SENSOR: only slave (\d)/.exec(line))) {
            var only = parseInt(m[1], 10);
            st.boot.singleSensor = only;
            st.slaves[only === 1 ? 2 : 1].used = false;
        } else if ((m = /^config ok chip=(\w+)/.exec(line))) {
            st.boot.chip = m[1];
        } else {
            st.ignored++;
        }
    }

    /* Feeds one complete line (without the line break). wall = the caller's clock in ms. */
    function feedLine(st, raw, wall) {
        var line = String(raw).replace(/\r$/, "").trim();
        if (!line) return;
        st.lines++;
        if (st.firstWall === null) st.firstWall = wall;
        st.lastWall = wall;
        var c = line.charAt(0);
        if (c === "#") { st.ignored++; return; }
        if (c === "{") return onJson(st, line, wall);
        if (line.indexOf("R,") === 0) return onReport(st, line.split(","), wall);
        if (line.indexOf("E,") === 0) return onHealth(st, line.split(","), wall);
        if (line.indexOf("S,") === 0) return onStats(st, line, wall);
        return onText(st, line, wall);
    }

    /* Splits a byte stream (as text chunks) into lines; the serial port delivers arbitrary pieces. */
    function createSplitter(onLine) {
        var buf = "";
        return {
            push: function (chunk) {
                buf += chunk;
                var i;
                while ((i = buf.indexOf("\n")) >= 0) {
                    onLine(buf.slice(0, i));
                    buf = buf.slice(i + 1);
                }
                if (buf.length > 65536) buf = buf.slice(-4096);   // a line that never ends: keep the tail only
            },
            flush: function () { if (buf) { onLine(buf); buf = ""; } }
        };
    }

    /* ---- derived views ---- */

    /* "nodata" | "quiet" | "live": is the master's USB output arriving at all? */
    function masterLink(st, wall) {
        if (st.lastWall === null) return "nodata";
        return wall - st.lastWall > MASTER_QUIET_MS ? "quiet" : "live";
    }

    /* Radio link master <-> slave: "unused" | "waiting" | "ok" | "late" | "dead" */
    function slaveLink(st, id) {
        var s = st.slaves[id];
        if (!s.used) return "unused";
        if (s.alive === false) return "dead";
        if (s.lastReportDev === null) {
            // no R lines (a JSONL log or MQTT): judge by the sample line's age of the last report
            if (typeof s.ageSf === "number") return s.ageSf <= 2 ? "ok" : s.ageSf <= 5 ? "late" : "dead";
            return s.alive === true ? "ok" : "waiting";
        }
        var age = st.devNow - s.lastReportDev;
        if (age <= LINK_OK_MS) return "ok";
        if (age <= LINK_LATE_MS) return "late";
        return "dead";
    }

    /* Reports received / polls sent for one slave from the master's last counter line, in % (null if not known). */
    function deliveryPct(st, id) {
        var m = st.master, polls = m.polls[id - 1], reports = m.reports[id - 1], retries = m.retries[id - 1];
        if (polls === null || reports === null) return null;
        var asked = polls - (retries || 0);   // superframes in which this slave was polled
        if (asked <= 0) return null;
        return Math.max(0, Math.min(100, 100 * reports / asked));
    }

    /* Overall headline for the banner. */
    function headline(st, wall) {
        var ml = masterLink(st, wall);
        if (ml === "nodata") return { level: "idle", title: "Waiting for the master", detail: "Connect the master board over USB" };
        if (ml === "quiet") return { level: "bad", title: "Master is silent", detail: "No output from the master for " + Math.round((wall - st.lastWall) / 1000) + " s: check the USB cable" };
        if (st.damage.active) return { level: "bad", title: "DAMAGE INDICATED", detail: "Natural frequency down " + (100 * (st.damage.drop || 0)).toFixed(1) + " %" };
        var f = st.fusion;
        if (f.cls === "LOCAL") return { level: "alert", title: "Vibration detected at sensor " + f.slave, detail: "LOCAL event: only this sensor is shaking" };
        if (f.cls === "BUILDING") return { level: "alert", title: "Building-wide vibration", detail: "BUILDING event: both sensors are shaking" };
        if (f.cls === "COMMISSIONING") return { level: "info", title: "Calibrating", detail: "Keep the sensors still while they learn the normal level" };
        if (f.cls === "AMBIENT") return { level: "ok", title: "All quiet", detail: "Monitoring: no vibration event" };
        if (f.cls === "NO_DATA") return { level: "warn", title: "No sensor data", detail: "The master is running but no sensor is reporting" };
        return { level: "info", title: "Master connected", detail: "Waiting for the first decision" };
    }

    /* A sensor's current vibration level in counts: from its last R line while that is fresh, otherwise ratio x learned
       normal level from the JSON lines (the same quantity: the ratio is the level divided by the normal level). */
    function vibLevel(st, id) {
        var s = st.slaves[id];
        if (s.std !== null && s.lastReportDev !== null && st.devNow - s.lastReportDev <= LINK_LATE_MS) return s.std;
        if (s.ratio !== null && s.ratio !== undefined && s.base) return s.ratio * s.base;
        return null;
    }

    function gate(st) { return typeof st.meta.gate === "number" ? st.meta.gate : DEFAULT_GATE; }

    return {
        createState: createState, feedLine: feedLine, createSplitter: createSplitter,
        masterLink: masterLink, slaveLink: slaveLink, deliveryPct: deliveryPct, headline: headline, gate: gate, vibLevel: vibLevel,
        CLASS_NAMES: CLASS_NAMES, SUPERFRAME_MS: SUPERFRAME_MS, LINK_OK_MS: LINK_OK_MS, LINK_LATE_MS: LINK_LATE_MS
    };
});
