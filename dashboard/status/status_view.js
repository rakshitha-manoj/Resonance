/* Resonance live status: draws a status_core state into status.html (banner, network picture, cards, chart, events). */
(function () {
    "use strict";
    var RS = window.ResonanceStatus;
    var $ = function (id) { return document.getElementById(id); };
    var LINK_TEXT = { ok: "connected", late: "reports late", dead: "not answering", waiting: "waiting", unused: "not fitted" };
    var LINK_LEVEL = { ok: "ok", late: "warn", dead: "bad", waiting: "idle", unused: "idle" };
    var COLORS = { 1: "#0c5394", 2: "#d08a00" };
    var lastReports = { 1: 0, 2: 0 };

    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function fmt(v, d) { return v === null || v === undefined || !isFinite(v) ? "--" : Number(v).toFixed(d); }
    function dur(ms) {
        if (ms === null || !isFinite(ms)) return "--";
        var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
        return h ? h + " h " + m + " min" : m ? m + " min " + (s % 60) + " s" : (s % 60) + " s";
    }
    function setLevel(el, level) { el.className = el.className.replace(/\blv-\w+/g, "").trim() + " lv-" + level; }

    function slaveCard(st, id) {
        var s = st.slaves[id], link = RS.slaveLink(st, id), gate = RS.gate(st);
        var age = s.lastReportDev === null || st.devNow === null ? null : st.devNow - s.lastReportDev;
        var pct = RS.deliveryPct(st, id);
        // vibration meter on a log scale from 10 to 10,000 counts, with the noise gate marked
        var lg = function (v) { return Math.max(0, Math.min(100, 100 * (Math.log10(Math.max(v, 10)) - 1) / 3)); };
        var hot = s.detecting || (s.std !== null && s.std > 10 * gate);
        var cw = st.meta.commissionWindows || 20;
        var calib = s.commissionN !== null && s.commissionN < cw && s.used
            ? '<dt>Calibrating</dt><dd>' + s.commissionN + ' of ' + cw + ' windows<div class="progress"><div style="width:' + (100 * s.commissionN / cw) + '%"></div></div></dd>' : "";
        var where = st.meta.floors && st.meta.floors[id - 1] ? " (floor " + st.meta.floors[id - 1] + ")" : "";
        return '<h3>Sensor ' + id + where + ' <span class="pill lv-' + LINK_LEVEL[link] + '">' + LINK_TEXT[link] + '</span>' +
            (s.detecting ? ' <span class="pill lv-alert">vibration</span>' : "") + '</h3>' +
            (s.used ? "" : '<p class="muted">This build uses one sensor only (SINGLE_SENSOR).</p>') +
            '<div class="meter"><div class="fill' + (hot ? " hot" : "") + '" style="width:' + (s.std === null ? 0 : lg(s.std)) + '%"></div>' +
            '<div class="mark" style="left:' + lg(gate) + '%" title="noise gate ' + gate + '"></div></div>' +
            '<div class="meter-legend"><span>10</span><span>vibration ' + fmt(s.std, 0) + ' counts</span><span>10,000</span></div>' +
            '<dl class="kv" style="margin-top:10px">' +
            '<dt>Last report</dt><dd>' + (age === null ? "none yet" : (age / 1000).toFixed(1) + " s ago") + '</dd>' +
            '<dt>Reports received</dt><dd>' + s.reports + (pct === null ? "" : " · " + pct.toFixed(0) + " % delivered") + '</dd>' +
            '<dt>Vs normal level</dt><dd>' + (s.ratio === null ? "--" : fmt(s.ratio, 2) + "× (event at " + (st.meta.T || 3) + "×)") + '</dd>' +
            '<dt>TinyML AE score</dt><dd>' + (s.ae === null ? "not ready" : fmt(s.ae, 2) + " (event at " + (st.meta.T_ae || 6) + ")") + '</dd>' +
            '<dt>Natural freq. f1</dt><dd>' + (s.f1 === null ? "not measured yet" : fmt(s.f1, 2) + " Hz" + (s.drop === null ? "" : Math.abs(s.drop) < 0.0005 ? " · same as normal" : " · " + fmt(Math.abs(100 * s.drop), 1) + (s.drop > 0 ? " % below normal" : " % above normal"))) + '</dd>' +
            '<dt>Tree class</dt><dd>' + (s.raw === null ? "--" : RS.CLASS_NAMES[s.raw] || s.raw) + '</dd>' +
            calib + '</dl>';
    }

    function sendPacket(id) {
        var path = $("link" + id), svg = $("topo");
        if (!path) return;
        var c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        c.setAttribute("r", "6"); c.setAttribute("class", "packet");
        var a = document.createElementNS("http://www.w3.org/2000/svg", "animateMotion");
        a.setAttribute("dur", "0.7s"); a.setAttribute("fill", "freeze"); a.setAttribute("keyPoints", "1;0"); a.setAttribute("keyTimes", "0;1");
        a.setAttribute("calcMode", "linear"); a.setAttribute("path", path.getAttribute("d"));
        c.appendChild(a); svg.appendChild(c);
        if (a.beginElement) a.beginElement();
        setTimeout(function () { c.remove(); }, 800);
    }

    function drawChart(st) {
        var cv = $("chart"), dpr = window.devicePixelRatio || 1;
        var w = cv.clientWidth, h = cv.clientHeight;
        if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
        var g = cv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        var L = 46, R = 10, T = 8, B = 22, pw = w - L - R, ph = h - T - B;
        var ink = getComputedStyle(document.body).color;
        var y = function (v) { var t = (Math.log10(Math.max(v, 10)) - 1) / 3; return T + ph * (1 - Math.max(0, Math.min(1, t))); };
        g.font = "11px system-ui, sans-serif"; g.fillStyle = ink; g.globalAlpha = .6;
        [10, 100, 1000, 10000].forEach(function (v) {
            g.fillText(v >= 1000 ? v / 1000 + "k" : String(v), 8, y(v) + 4);
            g.globalAlpha = .12; g.fillRect(L, y(v), pw, 1); g.globalAlpha = .6;
        });
        g.globalAlpha = 1;
        var gate = RS.gate(st);
        g.strokeStyle = "#888"; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(L, y(gate)); g.lineTo(L + pw, y(gate)); g.stroke(); g.setLineDash([]);
        var t1 = st.devNow, span = 120 * RS.SUPERFRAME_MS;
        if (t1 === null) return;
        var x = function (t) { return L + pw * (1 - (t1 - t) / span); };
        [1, 2].forEach(function (id) {
            var hs = st.slaves[id].history.filter(function (p) { return p.std !== null && t1 - p.dev <= span; });
            if (!hs.length) return;
            g.strokeStyle = COLORS[id]; g.lineWidth = 2; g.beginPath();
            hs.forEach(function (p, i) {
                var gap = i > 0 && p.dev - hs[i - 1].dev > 3 * RS.SUPERFRAME_MS;
                if (i === 0 || gap) g.moveTo(x(p.dev), y(p.std)); else g.lineTo(x(p.dev), y(p.std));
            });
            g.stroke();
            var last = hs[hs.length - 1];
            g.fillStyle = COLORS[id]; g.beginPath(); g.arc(x(last.dev), y(last.std), 3.5, 0, 7); g.fill();
        });
        g.fillStyle = ink; g.globalAlpha = .6;
        g.fillText("-" + Math.round(span / 1000) + " s", L, h - 6);
        g.fillText("now", L + pw - 22, h - 6);
        g.globalAlpha = 1;
    }

    function render(st, wall, sourceLabel) {
        var hl = RS.headline(st, wall), ml = RS.masterLink(st, wall);
        setLevel($("banner"), hl.level);
        $("bannerTitle").textContent = hl.title;
        $("bannerDetail").textContent = hl.detail;
        $("bannerSource").textContent = sourceLabel || "";

        // network picture
        $("linkUsb").setAttribute("class", "link usb " + ml);
        $("nodeM").setAttribute("class", "node " + (ml === "live" ? "st-ok" : ml === "quiet" ? "st-dead" : ""));
        $("nodeMSub").textContent = st.boot.chip ? "ESP32 · " + st.boot.chip + " build" : st.master.sf !== null ? "superframe " + st.master.sf : "ESP32 coordinator";
        [1, 2].forEach(function (id) {
            var link = RS.slaveLink(st, id), s = st.slaves[id];
            $("link" + id).setAttribute("class", "link " + link);
            var lab = $("link" + id + "Label");
            lab.textContent = LINK_TEXT[link];
            lab.setAttribute("fill", getComputedStyle(document.documentElement).getPropertyValue("--" + (LINK_LEVEL[link] === "warn" ? "warn" : LINK_LEVEL[link] === "bad" ? "bad" : LINK_LEVEL[link] === "ok" ? "ok" : "idle")));
            $("node" + id).setAttribute("class", "node st-" + link + (s.detecting ? " detecting" : ""));
            $("node" + id + "Sub").textContent = s.std === null ? (s.used ? "slave " + id : "not fitted") : "vibration " + Math.round(s.std);
            if (s.reports > lastReports[id]) sendPacket(id);
            lastReports[id] = s.reports;
            $("card" + id).innerHTML = slaveCard(st, id);
        });

        // master card
        var mp = $("cardMPill");
        mp.textContent = ml === "live" ? "online" : ml === "quiet" ? "silent" : "offline";
        setLevel(mp, ml === "live" ? "ok" : ml === "quiet" ? "bad" : "idle");
        $("mUsb").textContent = st.lastWall === null ? "none yet" : ml === "live" ? "receiving (" + st.lines + " lines)" : "nothing for " + Math.round((wall - st.lastWall) / 1000) + " s";
        $("mUp").textContent = dur(st.devNow);
        $("mSf").textContent = st.fusion.sfDev !== null && st.fusion.sfDev !== undefined ? st.fusion.sfDev : st.master.sf !== null ? st.master.sf : "--";
        $("mBeacons").textContent = st.master.beacons === null || isNaN(st.master.beacons) ? "--" : st.master.beacons + (st.master.skipped ? " (" + st.master.skipped + " skipped)" : "");
        $("mClass").textContent = st.fusion.cls || "--";
        $("mEvents").textContent = st.fusion.events === null || st.fusion.events === undefined ? "--" : st.fusion.events;
        $("mRestarts").textContent = st.master.restarts;

        // events
        var ul = $("events");
        if (st.events.length) {
            ul.innerHTML = st.events.slice(0, 60).map(function (e) {
                var t = e.dev === null ? "--" : dur(e.dev);
                return '<li class="ev-' + e.level + '"><time>' + esc(t) + '</time><i class="dot"></i><span>' + esc(e.text) + '</span></li>';
            }).join("");
        }
        drawChart(st);
        if (window.ResonanceBuilding) window.ResonanceBuilding.update(st);
    }

    function resetView() { lastReports = { 1: 0, 2: 0 }; }

    if (window.ResonanceBuilding) window.ResonanceBuilding.attach($("building"));
    window.ResonanceView = { render: render, reset: resetView };
})();
