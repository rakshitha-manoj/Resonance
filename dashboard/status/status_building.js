/* Resonance live status: floor-by-floor building view.
 * Draws the model building (3 storeys on the prototype, 10 in the simulator) and moves each floor sideways in proportion
 * to how hard it is shaking. Floors with a sensor use that sensor's live vibration level; floors without one are
 * ESTIMATED by straight-line interpolation between the ground (no motion) and the nearest sensors, and are drawn
 * hatched so they are not mistaken for measurements.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./status_core.js"));
    else root.ResonanceBuilding = factory(root.ResonanceStatus);
})(typeof self !== "undefined" ? self : this, function (RS) {
    "use strict";
    var TOP_LEVEL = 5000;   // vibration level (counts) drawn as the largest sway; tapping a desk gives 1,700-6,700

    /* 0..1 shaking intensity from a vibration level: 0 at or below the noise gate, 1 at TOP_LEVEL (log scale). */
    function intensity(std, gate) {
        if (std === null || std === undefined || !isFinite(std) || std <= gate) return 0;
        var t = (Math.log10(std) - Math.log10(gate)) / (Math.log10(TOP_LEVEL) - Math.log10(gate));
        return Math.max(0, Math.min(1, t));
    }

    function storeys(st) {
        var f = st.meta.floors || [], top = 0;
        f.forEach(function (x) { if (x > top) top = x; });
        if (st.meta.source === "netsim") top = Math.max(top, 10);
        return Math.max(3, top);
    }

    /* Per floor (1..N): {level 0..1 or null, measured: bool, sensor: id or null, detecting, link} */
    function floors(st) {
        var n = storeys(st), gate = RS.gate(st), out = [], known = [{ floor: 0, level: 0 }];
        var fl = st.meta.floors || [1, 3];
        for (var k = 1; k <= n; k++) out[k] = { floor: k, level: null, measured: false, sensor: null, detecting: false, link: null, std: null };
        [1, 2].forEach(function (id) {
            var k = fl[id - 1];
            if (!k || k > n) return;
            var s = st.slaves[id], link = RS.slaveLink(st, id), f = out[k];
            f.sensor = id; f.link = link; f.detecting = s.detecting;
            if (link === "ok" || link === "late") {
                var v = RS.vibLevel(st, id);
                f.level = intensity(v, gate); f.std = v; f.measured = v !== null;
                if (!f.measured) return;
                known.push({ floor: k, level: f.level });
            }
        });
        known.sort(function (a, b) { return a.floor - b.floor; });
        if (known.length > 1) {
            for (var j = 1; j <= n; j++) {
                if (out[j].measured) continue;
                var lo = known[0], hi = null;
                for (var i = 0; i < known.length; i++) {
                    if (known[i].floor <= j) lo = known[i];
                    else { hi = known[i]; break; }
                }
                out[j].level = hi ? lo.level + (hi.level - lo.level) * (j - lo.floor) / (hi.floor - lo.floor) : lo.level;
            }
        }
        return out.slice(1);
    }

    /* ---------- drawing (browser only) ---------- */
    var svg = null, cur = [], target = [], info = [], nFloors = 0, damage = false, phase = 0, lastT = 0;
    var NS = "http://www.w3.org/2000/svg";
    var W = 340, H = 330, X0 = 122, BW = 118, GROUND = 300, MAXSWAY = 28;

    function el(name, attrs, parent) {
        var e = document.createElementNS(NS, name);
        for (var k in attrs) e.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(e);
        return e;
    }

    function build(n) {
        nFloors = n;
        svg.innerHTML = "";
        var defs = el("defs", {}, svg);
        var pat = el("pattern", { id: "bHatch", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
        el("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: "currentColor", "stroke-width": 1.5, opacity: 0.35 }, pat);
        el("rect", { x: 20, y: GROUND, width: W - 40, height: 8, rx: 2, class: "b-ground" }, svg);
        svg.appendChild(el("g", { id: "bFrame" }));
        svg.appendChild(el("g", { id: "bFloors" }));
        svg.appendChild(el("g", { id: "bLabels" }));
        cur = []; target = [];
        for (var k = 0; k < n; k++) { cur.push(0); target.push(0); }
    }

    function storeyH() { return Math.min(70, (GROUND - 30) / nFloors); }

    function frame(t) {
        var dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
        lastT = t;
        phase += dt * 2 * Math.PI * 1.6;   // drawn sway frequency (the real f1 is about 7 Hz, too fast to watch)
        if (svg && nFloors) draw();
        requestAnimationFrame(frame);
    }

    function draw() {
        var h = storeyH(), frameG = svg.querySelector("#bFrame"), floorsG = svg.querySelector("#bFloors"), labels = svg.querySelector("#bLabels");
        var xs = [0];
        for (var k = 0; k < nFloors; k++) {
            cur[k] += (target[k] - cur[k]) * 0.12;   // ease towards the latest level
            var a = cur[k] < 0.01 ? 0.6 : cur[k] * MAXSWAY;
            xs.push(a * Math.sin(phase + k * 0.25));
        }
        // columns: left and right, through every floor's offset
        var left = "M" + X0 + " " + GROUND, right = "M" + (X0 + BW) + " " + GROUND;
        for (var j = 1; j <= nFloors; j++) {
            var y = GROUND - j * h;
            left += " L" + (X0 + xs[j]).toFixed(1) + " " + y;
            right += " L" + (X0 + BW + xs[j]).toFixed(1) + " " + y;
        }
        frameG.innerHTML = '<path class="b-col" d="' + left + '"/><path class="b-col" d="' + right + '"/>';
        var fl = "", lab = "";
        for (var i = 1; i <= nFloors; i++) {
            var f = info[i - 1] || {}, yy = GROUND - i * h, cls = "b-slab";
            if (f.level === null || f.level === undefined) cls += " b-unknown";
            else if (f.detecting || f.level > 0.66) cls += " b-hot";
            else if (f.level > 0.25) cls += " b-warm";
            else cls += " b-calm";
            if (!f.measured) cls += " b-est";
            if (damage && i === 1) cls += " b-damage";
            fl += '<rect class="' + cls + '" x="' + (X0 - 8 + xs[i]).toFixed(1) + '" y="' + (yy - 5) + '" width="' + (BW + 16) + '" height="10" rx="3"/>';
            if (!f.measured) fl += '<rect x="' + (X0 - 8 + xs[i]).toFixed(1) + '" y="' + (yy - 5) + '" width="' + (BW + 16) + '" height="10" rx="3" fill="url(#bHatch)"/>';
            if (f.sensor) {
                var cx = X0 + BW / 2 + xs[i];
                fl += '<circle class="b-sensor' + (f.detecting ? " b-sensor-hot" : "") + (f.link === "dead" || f.link === "unused" ? " b-sensor-off" : "") +
                    '" cx="' + cx.toFixed(1) + '" cy="' + (yy - 14) + '" r="7"/>';
                if (f.detecting) fl += '<circle class="b-ring" cx="' + cx.toFixed(1) + '" cy="' + (yy - 14) + '" r="13"/>';
            }
            var txt = "Floor " + i + (f.sensor ? " · S" + f.sensor : "");
            var val = f.sensor ? (f.measured ? Math.round(f.std) : f.link === "unused" ? "not fitted" : f.link === "waiting" ? "waiting" : "no data")
                : (f.level === null || f.level === undefined ? "--" : "est.");
            lab += '<text class="b-lab" x="12" y="' + (yy + 4) + '">' + txt + '</text>' +
                '<text class="b-val" x="' + (W - 10) + '" y="' + (yy + 4) + '">' + val + '</text>';
        }
        floorsG.innerHTML = fl;
        labels.innerHTML = lab;
    }

    function attach(svgEl) {
        svg = svgEl;
        svg.setAttribute("viewBox", "0 0 " + W + " " + H);
        requestAnimationFrame(frame);
    }

    function update(st) {
        if (!svg) return;
        var n = storeys(st);
        if (n !== nFloors) build(n);
        info = floors(st);
        for (var k = 0; k < n; k++) target[k] = info[k].level === null ? 0 : info[k].level;
        damage = st.damage.active;
    }

    return { attach: attach, update: update, floors: floors, storeys: storeys, intensity: intensity };
});
