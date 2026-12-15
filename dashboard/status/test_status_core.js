/* Tests for status_core.js on real master output captured from the two-board prototype (December 2026).
 * Run: node dashboard/status/test_status_core.js
 *   fixtures/master_usb_ambient.txt  master + slave 1 at rest: R, sample and S lines, unchanged capture. It ends with a
 *                                    real DAMAGE BEGIN: on a desk the f1 tracker drifted 11 % (a desk is not a building)
 *   fixtures/master_usb_tapping.txt  desk tapped then left alone: LOCAL -> AMBIENT (duplicate lines from the serial
 *                                    monitor and lines it cut in half were removed; nothing was edited)
 */
"use strict";
var fs = require("fs");
var path = require("path");
var RS = require("./status_core.js");

var failures = 0, count = 0;
function check(name, cond, extra) {
    count++;
    if (!cond) { failures++; console.log("FAIL " + name + (extra !== undefined ? "  (" + JSON.stringify(extra) + ")" : "")); }
    else console.log("PASS " + name);
}

function load(name) {
    var st = RS.createState();
    var wall = 0;
    fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8").split("\n").forEach(function (l) {
        wall += 50;
        RS.feedLine(st, l, wall);
    });
    return { st: st, wall: wall };
}

/* --- real capture: at rest --- */
(function () {
    var r = load("master_usb_ambient.txt"), st = r.st;
    check("ambient: R lines counted for slave 1", st.slaves[1].reports === 43, st.slaves[1].reports);
    check("ambient: no report from slave 2", st.slaves[2].reports === 0);
    check("ambient: decision is AMBIENT", st.fusion.cls === "AMBIENT", st.fusion.cls);
    check("ambient: headline shows the DAMAGE line at the end", RS.headline(st, r.wall).title === "DAMAGE INDICATED", RS.headline(st, r.wall));
    check("ambient: slave 1 link ok", RS.slaveLink(st, 1) === "ok", RS.slaveLink(st, 1));
    check("ambient: slave 2 dead (one-sensor build, never answered)", RS.slaveLink(st, 2) === "dead", RS.slaveLink(st, 2));
    check("ambient: master counters parsed", st.master.sf === 80 && st.master.reports[0] === 71 && st.master.missed[0] === 10, st.master);
    var pct = RS.deliveryPct(st, 1);
    check("ambient: delivery 71 of 81 superframes", Math.abs(pct - 100 * 71 / 81) < 1e-9, pct);
    check("ambient: slave 2 delivery 0 %", RS.deliveryPct(st, 2) === 0, RS.deliveryPct(st, 2));
    var s1 = st.slaves[1];
    check("ambient: still-desk vibration level 26-70 counts", s1.std > 20 && s1.std < 70, s1.std);
    check("ambient: AE ratio parsed (AE ready flag set)", s1.ae !== null && s1.ae > 0 && s1.ae < 6, s1.ae);
    check("ambient: f1 valid and commissioned at the end (flags 29)", s1.flags === 29 && Math.abs(s1.f1 - 7.407) < 1e-9 && Math.abs(s1.drop - 0.1112) < 1e-9, s1);
    check("ambient: std ratio from the sample line", s1.ratio !== null && s1.ratio < 3, s1.ratio);
    check("ambient: damage line parsed", st.damage.active === true && Math.abs(st.damage.drop - 0.1112303) < 1e-9, st.damage);
    check("ambient: damage event logged", /DAMAGE indicated: natural frequency down 11.1 %/.test(st.events[0].text), st.events[0]);
    check("ambient: nobody detecting", !s1.detecting && !st.slaves[2].detecting);
    check("ambient: CSV header comment lines are not malformed", st.malformed === 0, st.malformed);
})();

/* --- real capture: before the damage line the headline is "All quiet" --- */
(function () {
    var st = RS.createState(), w = 0;
    var lines = fs.readFileSync(path.join(__dirname, "fixtures", "master_usb_ambient.txt"), "utf8").split("\n");
    for (var i = 0; i < lines.length && lines[i].indexOf('"damage"') < 0; i++) RS.feedLine(st, lines[i], w += 50);
    check("ambient: all quiet before the damage line", RS.headline(st, w).level === "ok", RS.headline(st, w));
})();

/* --- real capture: tapping, then quiet --- */
(function () {
    var r = load("master_usb_tapping.txt"), st = r.st;
    var texts = st.events.map(function (e) { return e.text; });
    check("tapping: ends AMBIENT", st.fusion.cls === "AMBIENT", st.fusion.cls);
    check("tapping: 'vibration stopped' event logged", texts.some(function (t) { return /Vibration stopped/.test(t); }), texts);
    check("tapping: no malformed lines", st.malformed === 0, st.malformed);
    check("tapping: event already running when the log starts is announced", texts.some(function (t) { return /Vibration detected at sensor 1/.test(t); }), texts);
    var peak = Math.max.apply(null, st.slaves[1].history.map(function (h) { return h.std || 0; }));
    check("tapping: tapping level well above the noise gate", peak > 10 * RS.gate(st), peak);
})();

/* --- LOCAL detection state at the moment of tapping --- */
(function () {
    var st = RS.createState();
    var lines = fs.readFileSync(path.join(__dirname, "fixtures", "master_usb_tapping.txt"), "utf8").split("\n");
    var w = 0, sawLocal = false;
    for (var i = 0; i < lines.length; i++) {
        RS.feedLine(st, lines[i], w += 50);
        if (st.fusion.cls === "LOCAL") {
            sawLocal = true;
            check("tapping: sensor 1 marked detecting during LOCAL", st.slaves[1].detecting === true);
            check("tapping: headline names sensor 1", /sensor 1/.test(RS.headline(st, w).title), RS.headline(st, w));
            break;
        }
    }
    check("tapping: LOCAL seen", sawLocal);
})();

/* --- synthetic edge cases --- */
(function () {
    var st = RS.createState();
    check("empty: waiting for master", RS.headline(st, 0).level === "idle");
    RS.feedLine(st, "boot ok Dec 12 2026 10:00:00 role=master id=0", 10);
    RS.feedLine(st, "SINGLE_SENSOR: only slave 1 is used (LOCAL / AMBIENT and DAMAGE; BUILDING needs two sensors)", 20);
    check("boot: role parsed", st.boot.role === "master" && st.boot.id === 0);
    check("single sensor: slave 2 unused", RS.slaveLink(st, 2) === "unused");
    RS.feedLine(st, '{"type":"node","t_us":5000000,"sf":3,"slave":2,"state":"DEAD"}', 30);
    check("single sensor: no alarm for the unfitted sensor", st.events.every(function (e) { return !/Sensor 2/.test(e.text); }));
    RS.feedLine(st, "R,6000,1,4,4,0,0,1,50.0,0.1,10.0,5.0,3.0,nan,nan,nan", 40);
    check("R: low-signal flag, AE not ready -> ae null", st.slaves[1].ae === null && st.slaves[1].flags === 1);
    check("R: link ok right after a report", RS.slaveLink(st, 1) === "ok");
    RS.feedLine(st, '{"type":"sample","t_us":11000000,"sf":7,"class":"AMBIENT","slave":0,"r1":1.0,"r2":null,"alive":[true,false]}', 50);
    check("link late after 5 s without a report", RS.slaveLink(st, 1) === "late", RS.slaveLink(st, 1));
    RS.feedLine(st, '{"type":"sample","t_us":20000000,"sf":14,"class":"AMBIENT","slave":0,"r1":null,"r2":null,"alive":[true,false]}', 60);
    check("link dead after 14 s without a report", RS.slaveLink(st, 1) === "dead");
    RS.feedLine(st, "E,21000,1,DEAD", 70);
    check("E line: DEAD event", st.events[0].level === "bad" && /Sensor 1 stopped/.test(st.events[0].text), st.events[0]);
    check("master quiet after 5 s of silence", RS.masterLink(st, 70 + 6000) === "quiet" && RS.headline(st, 70 + 6000).level === "bad");
    RS.feedLine(st, '{"type":"damage","t_us":22000000,"sf":15,"state":"BEGIN","drop":0.031,"f1":[6.9,null],"f1_0":[7.1,null]}', 80);
    check("damage: headline", RS.headline(st, 90).title === "DAMAGE INDICATED");
    RS.feedLine(st, "{not json", 90);
    RS.feedLine(st, "R,1,9,1", 95);
    check("malformed lines counted, not fatal", st.malformed === 2, st.malformed);
    RS.feedLine(st, "boot ok Dec 12 2026 10:00:00 role=slave id=1", 100);
    check("slave board plugged in: warning", /not the master/.test(st.events[0].text), st.events[0]);
})();

/* --- line splitter: serial chunks arrive in arbitrary pieces --- */
(function () {
    var got = [];
    var sp = RS.createSplitter(function (l) { got.push(l); });
    sp.push("R,1,1,0,0,0,0,0,1,1,1,1,1,1,1,1\r\nE,2,1,AL");
    sp.push("IVE\r\n{\"type\":");
    sp.push("\"restart\"}\n");
    check("splitter: three complete lines", got.length === 3 && got[1] === "E,2,1,ALIVE\r" && got[2] === '{"type":"restart"}', got);
})();

/* --- demo script: the whole story parses and every state is reached --- */
(function () {
    var D = require("./status_demo.js");
    var st = RS.createState(), d = D.create(7), w = 0, seen = {}, links2 = {};
    for (var i = 0; i < 120; i++) {
        d.step().forEach(function (l) { RS.feedLine(st, l, w += 10); });
        seen[st.fusion.cls + (st.fusion.cls === "LOCAL" ? st.fusion.slave : "")] = true;
        links2[RS.slaveLink(st, 2)] = true;
    }
    check("demo: no malformed lines", st.malformed === 0, st.malformed);
    check("demo: calibration, quiet, LOCAL at sensor 1 and BUILDING all shown", seen.COMMISSIONING && seen.AMBIENT && seen.LOCAL1 && seen.BUILDING, seen);
    check("demo: sensor 2 goes down and comes back", links2.dead && links2.ok, links2);
    check("demo: labelled as demo data", st.meta.source === "demo");
})();

/* --- building view: floor levels (measured where a sensor is, estimated elsewhere) --- */
(function () {
    var B = require("./status_building.js");
    var st = RS.createState(), w = 0;
    function feed(l) { RS.feedLine(st, l, w += 10); }
    check("building: 3 storeys on the prototype by default", B.storeys(st) === 3);
    check("building: no data -> every floor unknown", B.floors(st).every(function (f) { return f.level === null; }));
    feed('{"type":"meta","schema":3,"source":"master","T":3,"T_ae":6,"gate":92.12,"floors":[1,3],"commission_windows":20}');
    feed("R,1000,1,0,0,1,1,4,3000.0,5.0,7.0,900.0,7.0,30.0,nan,nan");
    feed("R,1003,2,0,0,0,0,5,50.0,0.1,20.0,15.0,20.0,1.0,nan,nan");
    var f = B.floors(st);
    check("building: floor 1 measured from sensor 1", f[0].measured && f[0].sensor === 1 && f[0].level > 0.5, f[0]);
    check("building: floor 3 measured from sensor 2, below the gate -> 0", f[2].measured && f[2].sensor === 2 && f[2].level === 0, f[2]);
    check("building: floor 2 estimated between them, not measured", !f[1].measured && Math.abs(f[1].level - f[0].level / 2) < 1e-9, f[1]);
    check("building: intensity 0 at the gate, 1 at 5000", B.intensity(92.12, 92.12) === 0 && B.intensity(5000, 92.12) === 1);
    var st2 = RS.createState();
    RS.feedLine(st2, '{"type":"meta","schema":3,"source":"netsim","floors":[5,10]}', 1);
    check("building: 10 storeys for the simulator log", B.storeys(st2) === 10);
    var st3 = RS.createState();
    RS.feedLine(st3, "SINGLE_SENSOR: only slave 1 is used", 1);
    RS.feedLine(st3, "R,1000,1,0,0,0,0,5,2000.0,0.1,20.0,15.0,20.0,1.0,nan,nan", 2);
    var f3 = B.floors(st3);
    check("building: one-sensor build, floor 3 sensor 'not fitted' and floors above floor 1 estimated", f3[2].link === "unused" && !f3[2].measured && !f3[1].measured && f3[0].measured, f3);
})();

/* --- JSON-only logs (replay / MQTT): the dashboard's simulated damage demo has no R lines --- */
(function () {
    var B = require("./status_building.js");
    var lines = fs.readFileSync(path.join(__dirname, "..", "demo_events_sim.jsonl"), "utf8").split("\n");
    var st = RS.createState(), w = 0, sawLocal = null;
    for (var i = 0; i < lines.length; i++) {
        RS.feedLine(st, lines[i], w += 10);
        if (!sawLocal && st.fusion.cls === "LOCAL") {
            var f = B.floors(st), sid = st.fusion.slave, fl = st.meta.floors[sid - 1];
            sawLocal = { slave: sid, floor: fl, level: f[fl - 1].level, measured: f[fl - 1].measured, link: RS.slaveLink(st, sid), v: RS.vibLevel(st, sid), base: st.slaves[sid].base };
        }
    }
    check("jsonl: no R lines in this log", st.slaves[1].reports === 0 && st.slaves[2].reports === 0);
    check("jsonl: 10 storeys (simulator log)", B.storeys(st) === 10);
    check("jsonl: links judged from the report age", RS.slaveLink(st, 1) === "ok" && RS.slaveLink(st, 2) === "ok", [RS.slaveLink(st, 1), RS.slaveLink(st, 2)]);
    check("jsonl: LOCAL event reached", sawLocal !== null);
    check("jsonl: the shaking floor is measured from ratio x normal level", sawLocal && sawLocal.measured && sawLocal.base > 0 && sawLocal.v > RS.gate(st) && sawLocal.level > 0, sawLocal);
    check("jsonl: DAMAGE at the end of the demo", st.damage.active === true);
})();

console.log(count + " checks, " + failures + " failures");
process.exit(failures ? 1 : 0);
