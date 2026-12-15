/* Resonance live status: a scripted demo that prints the same lines a master would, so the screen can be shown and
 * tested without boards. The page labels it SYNTHETIC: these numbers are written by this script, not measured.
 * Story (superframes of 1.4 s): calibration (20), quiet, a tap at sensor 1 (LOCAL), quiet, shaking at both sensors
 * (BUILDING), quiet, sensor 2 loses power (DEAD) and comes back (ALIVE), then the cycle repeats from "quiet".
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.ResonanceDemo = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";
    var SF_MS = 1400, CW = 20, GATE = 92.12;

    function create(seed) {
        var x = seed || 12345;
        function rnd() { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; }
        var sf = 0, events = 0, cls = null, slaveCls = 0;
        var c = { beacons: 0, polls: [0, 0], retries: [0, 0], reports: [0, 0], missed: [0, 0] };
        var alive = [null, null], base = [null, null], epoch = "5eed" + "c0de";

        // phase of the story for a superframe number (after calibration the story loops with period 90)
        function phase(n) {
            if (n < CW) return "calib";
            var k = (n - CW) % 90;
            if (k >= 15 && k < 22) return "local";
            if (k >= 35 && k < 42) return "building";
            if (k >= 55 && k < 66) return "s2down";
            return "quiet";
        }

        function fmt(v, d) { return v === null ? "nan" : v.toFixed(d); }

        function step() {
            var out = [], t = sf * SF_MS + 1200, ph = phase(sf);
            if (sf === 0) {
                out.push("boot ok Dec 15 2026 10:00:00 role=master id=0");
                out.push('{"type":"meta","schema":3,"source":"demo","rule":"f","T":3,"T_ae":6,"gate":' + GATE + ',"debounce":1,"commission_windows":' + CW + ',"status_every_sf":64,"dmg_delta":0.02,"dmg_p":32,"superframe_s":1.4,"floors":[1,3],"epoch":' + parseInt(epoch, 16) + ',"samples":true}');
            }
            c.beacons++;
            var r = [null, null], ae = [null, null], f1 = [null, null];
            for (var id = 1; id <= 2; id++) {
                var i = id - 1;
                c.polls[i]++;
                var down = id === 2 && ph === "s2down";
                if (down) {
                    c.retries[i]++; c.polls[i]++; c.missed[i]++;
                    continue;
                }
                var shaking = ph === "building" || (ph === "local" && id === 1);
                var std = shaking ? 1700 + 5000 * rnd() : 35 + 25 * rnd();
                var aeReady = sf >= CW, f1ok = sf >= CW + 10;
                var aeV = aeReady ? (shaking ? 20 + 60 * rnd() : 0.8 + 1.2 * rnd()) : null;
                var f1V = f1ok ? 7.05 + 0.04 * (rnd() - 0.5) : null;
                var flags = (std < GATE ? 1 : 0) | (aeReady ? 4 : 0) | (f1ok ? 8 | 16 : 0);
                var raw = shaking ? 1 : 0;
                out.push(["R", t + 3 + 2 * id, id, sf, 1000 + sf, raw, raw, flags, std.toFixed(3), (shaking ? 6 + 4 * rnd() : rnd() - 0.5).toFixed(3),
                    (shaking ? 6 + 2 * rnd() : 10 + 30 * rnd()).toFixed(3), (std / 3).toFixed(3), (5 + 40 * rnd()).toFixed(3),
                    fmt(aeV, 3), fmt(f1V, 3), f1ok ? fmt((7.05 - f1V) / 7.05, 4) : "nan"].join(","));
                c.reports[i]++;
                if (sf < CW) base[i] = base[i] === null ? std : (base[i] * sf + std) / (sf + 1);
                r[i] = sf >= CW ? std / base[i] : null;
                ae[i] = aeV; f1[i] = f1V;
            }
            // health changes: DEAD after 3 missed superframes, ALIVE again at the first report
            var nowAlive = [true, !(ph === "s2down" && (sf - CW) % 90 >= 57)];
            for (var j = 0; j < 2; j++) {
                if (alive[j] !== null && alive[j] !== nowAlive[j]) {
                    out.push("E," + (t + 40) + "," + (j + 1) + "," + (nowAlive[j] ? "ALIVE" : "DEAD"));
                    out.push('{"type":"node","t_us":' + (t + 40) * 1000 + ',"sf":' + sf + ',"slave":' + (j + 1) + ',"state":"' + (nowAlive[j] ? "ALIVE" : "DEAD") + '"}');
                }
                alive[j] = nowAlive[j];
            }
            var newCls, newSlave = 0;
            if (ph === "calib") newCls = "COMMISSIONING";
            else if (ph === "local") { newCls = "LOCAL"; newSlave = 1; }
            else if (ph === "building") newCls = "BUILDING";
            else newCls = "AMBIENT";
            var common = '"t_us":' + (t + 50) * 1000 + ',"sf":' + sf + ',"class":"' + newCls + '","slave":' + newSlave +
                ',"degraded_alive":' + (alive[1] ? 0 : 1) + ',"r1":' + (r[0] === null ? "null" : r[0].toFixed(4)) + ',"r2":' + (r[1] === null ? "null" : r[1].toFixed(4)) +
                ',"ae":[' + (ae[0] === null ? "null" : ae[0].toFixed(3)) + "," + (ae[1] === null ? "null" : ae[1].toFixed(3)) + ']' +
                ',"f1":[' + (f1[0] === null ? "null" : f1[0].toFixed(3)) + "," + (f1[1] === null ? "null" : f1[1].toFixed(3)) + '],"drop":[null,null],"dmg":0' +
                ',"alive":[' + alive[0] + "," + alive[1] + '],"commission_n":[' + Math.min(sf + 1, CW) + "," + Math.min(sf + 1, CW) + '],"closed":' + (sf + 1);
            var starts = (newCls === "LOCAL" || newCls === "BUILDING") && (cls !== newCls || slaveCls !== newSlave);
            if (starts) events++;
            if (starts) out.push('{"type":"begin",' + common + ',"events":' + events + "}");
            else if (cls !== null && (cls !== newCls || slaveCls !== newSlave)) out.push('{"type":"change",' + common + ',"events":' + events + "}");
            out.push('{"type":"sample",' + common + "}");
            cls = newCls; slaveCls = newSlave;
            if (sf % 20 === 19) {
                out.push("S,sf=" + (sf + 1) + ",epoch=" + epoch + ",beacons=" + c.beacons + ",skipped=0,polls=" + c.polls.join("/") + ",retries=" + c.retries.join("/") +
                    ",reports=" + c.reports.join("/") + ",missed=" + c.missed.join("/") + ",alive=" + (alive[0] ? 1 : 0) + "/" + (alive[1] ? 1 : 0));
            }
            sf++;
            return out;
        }

        return { step: step, superframeMs: SF_MS };
    }

    return { create: create };
});
