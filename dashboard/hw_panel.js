/* Resonance dashboard: "Boards" and "Floor by floor" panels.
 * Uses the live-status engine (status/status_core.js) and building view (status/status_building.js) on the same lines the
 * dashboard reads, from every source: USB, MQTT, replayed logs and the demos. index.html calls three hooks:
 *   ResonanceHW.reset(mode, kind)  when a new source starts
 *   ResonanceHW.take(line, live)   for every line, before the dashboard parses it
 *   ResonanceHW.render(S)          on every dashboard render (S = the dashboard's state, for the replay playhead)
 * Live lines are applied at once. Replayed lines are kept and applied up to the dashboard's playhead, so the panels follow
 * play, pause and seek.
 */
(function () {
    "use strict";
    var RS = window.ResonanceStatus, B = window.ResonanceBuilding;
    if (!RS) return;
    var $ = function (id) { return document.getElementById(id); };
    var st = RS.createState(), mode = "none", kind = "", lines = [], fed = 0, fedT = -Infinity, lastT = null;
    var LINK_TEXT = { ok: "connected", late: "reports late", dead: "not answering", waiting: "waiting", unused: "not fitted" };
    var LINK_CLS = { ok: "hw-ok", late: "hw-warn", dead: "hw-bad", waiting: "hw-idle", unused: "hw-idle" };

    function lineT(l) {
        var m;
        if ((m = /^[RE],(\d+),/.exec(l))) return +m[1];
        if ((m = /"t_us":(\d+)/.exec(l))) return +m[1] / 1000;
        return null;
    }

    function reset(newMode, newKind) {
        st = RS.createState(); mode = newMode || "none"; kind = newKind || "";
        lines = []; fed = 0; fedT = -Infinity; lastT = null;
    }

    function take(line, live) {
        if (live) { RS.feedLine(st, line, Date.now()); return; }
        var t = lineT(line);
        if (t === null) t = lastT === null ? -1 : lastT; else lastT = t;
        lines.push({ l: line, t: t });
    }

    function fmt(v, d) { return v === null || v === undefined || !isFinite(v) ? "--" : Number(v).toFixed(d); }

    function draw(wall) {
        var card = $("hwCard");
        if (!card) return;
        var ml = RS.masterLink(st, wall);
        var srcName = mode === "live" ? (kind === "mqtt" ? "MQTT broker" : "This computer (USB)") : mode === "replay" ? "Log file" : "No source";
        $("hwSrc").textContent = srcName;
        $("hwLinkSrc").setAttribute("class", "hw-link " + (ml === "live" ? "hw-ok hw-flow" : ml === "quiet" ? "hw-bad" : "hw-idle"));
        $("hwMasterSub").textContent = st.fusion.cls ? st.fusion.cls : ml === "nodata" ? "no data yet" : "running";
        $("hwMaster").setAttribute("class", "hw-node " + (ml === "live" ? "hw-ok" : ml === "quiet" ? "hw-bad" : "hw-idle"));
        var rows = "";
        [1, 2].forEach(function (id) {
            var s = st.slaves[id], link = RS.slaveLink(st, id), v = RS.vibLevel(st, id);
            $("hwLink" + id).setAttribute("class", "hw-link " + LINK_CLS[link] + (link === "ok" ? " hw-flow" : ""));
            $("hwNode" + id).setAttribute("class", "hw-node " + LINK_CLS[link] + (s.detecting ? " hw-hot" : ""));
            $("hwNode" + id + "Sub").textContent = v === null ? LINK_TEXT[link] : "vibration " + Math.round(v);
            $("hwLink" + id + "T").textContent = LINK_TEXT[link];
            var age = s.lastReportDev !== null && st.devNow !== null ? ((st.devNow - s.lastReportDev) / 1000).toFixed(1) + " s ago"
                : typeof s.ageSf === "number" ? s.ageSf + " superframe" + (s.ageSf === 1 ? "" : "s") + " ago" : "--";
            var pct = RS.deliveryPct(st, id);
            var floor = (st.meta.floors || [1, 3])[id - 1] || "--";   // same default as the building view
            rows += "<tr><td><b>Sensor " + id + "</b></td><td>" + floor + "</td><td><span class=\"hw-pill " + LINK_CLS[link] + "\">" + LINK_TEXT[link] + "</span>" +
                (s.detecting ? " <span class=\"hw-pill hw-bad\">vibration</span>" : "") + "</td><td>" + age + "</td><td>" +
                (pct === null ? "--" : pct.toFixed(0) + " %") + "</td><td>" + (v === null ? "--" : Math.round(v)) + "</td><td>" +
                (s.ratio === null || s.ratio === undefined ? "--" : fmt(s.ratio, 2) + "×") + "</td><td>" + fmt(s.ae, 2) + "</td></tr>";
        });
        $("hwRows").innerHTML = rows;
        var note = [];
        if (st.slaves[1].reports + st.slaves[2].reports === 0 && st.lines) note.push("This source has no per-report lines (R lines), so vibration is the learned normal level × the ratio, and the link state comes from the age of the last report.");
        if (st.boot.singleSensor) note.push("One-sensor build: sensor " + (st.boot.singleSensor === 1 ? 2 : 1) + " is not fitted.");
        $("hwNote").textContent = note.join(" ");
        if (B) B.update(st);
    }

    function render(S) {
        var wall;
        if (mode === "replay" && S) {
            var ph = S.playhead / 1000;
            if (ph < fedT) { st = RS.createState(); fed = 0; }
            while (fed < lines.length && lines[fed].t <= ph) { RS.feedLine(st, lines[fed].l, Math.max(0, lines[fed].t)); fed++; }
            fedT = ph;
            wall = st.lastWall === null ? 0 : Math.max(st.lastWall, Math.min(ph, st.lastWall + 1400));
        } else {
            wall = Date.now();
        }
        draw(wall);
    }

    if (B && $("hwBuilding")) B.attach($("hwBuilding"));
    window.ResonanceHW = { reset: reset, take: take, render: render, state: function () { return st; } };
})();
