/* Resonance live status: data sources for status.html.
 *   Live:   the master's USB serial port through the Web Serial API (Chrome or Edge on a computer), 115200 baud.
 *   Replay: a saved serial log (from this page's "Save captured log", or any serial monitor capture), played back at 4x.
 *   Demo:   status_demo.js, labelled SYNTHETIC.
 */
(function () {
    "use strict";
    var RS = window.ResonanceStatus, View = window.ResonanceView;
    var $ = function (id) { return document.getElementById(id); };
    var st = RS.createState(), label = "", mode = "idle";
    var capture = [], consoleLines = [];
    var port = null, reader = null, pipeDone = null;
    var timer = null;
    var MAX_CAPTURE = 500000;

    function start(newMode, newLabel) {
        stop();
        mode = newMode; label = newLabel;
        st = RS.createState(); capture = []; consoleLines = [];
        $("console").textContent = "";
        View.reset();
        $("btnSave").disabled = newMode !== "live";
    }

    function feed(line) {
        RS.feedLine(st, line, Date.now());
        if (mode === "live" && capture.length < MAX_CAPTURE) capture.push(line.replace(/\r$/, ""));
        consoleLines.push(line.replace(/\r$/, ""));
        if (consoleLines.length > 200) consoleLines.shift();
    }

    var splitter = RS.createSplitter(feed);

    function pill(text, level) {
        var p = $("usbPill");
        p.textContent = text;
        p.className = "pill lv-" + level;
    }

    /* ---------- live over USB ---------- */
    async function connect() {
        if (!("serial" in navigator)) {
            alert("This browser cannot open serial ports. Open this page in Google Chrome or Microsoft Edge on a computer.\n\nYou can still use Replay or Demo.");
            return;
        }
        var p;
        try {
            p = await navigator.serial.requestPort();   // the browser lists the ports; pick the master's COM port
        } catch (e) { return; }                         // the user closed the chooser
        start("live", "LIVE · USB");
        try {
            await p.open({ baudRate: 115200 });
        } catch (e) {
            pill("port busy", "bad");
            alert("Could not open the port: " + e.message + "\n\nClose the Arduino / PlatformIO serial monitor (only one program can use the port) and try again.");
            return;
        }
        port = p;
        pill("connected", "ok");
        $("btnConnect").classList.add("hidden");
        $("btnDisconnect").classList.remove("hidden");
        var dec = new TextDecoderStream();
        pipeDone = port.readable.pipeTo(dec.writable).catch(function () {});
        reader = dec.readable.getReader();
        try {
            for (;;) {
                var r = await reader.read();
                if (r.done) break;
                splitter.push(r.value);
            }
        } catch (e) {
            pill("disconnected", "bad");
        } finally {
            await closePort();
        }
    }

    async function closePort() {
        var p = port;
        port = null;
        if (reader) { try { await reader.cancel(); } catch (e) {} reader = null; }
        if (pipeDone) { try { await pipeDone; } catch (e) {} pipeDone = null; }
        if (p) { try { await p.close(); } catch (e) {} }
        $("btnConnect").classList.remove("hidden");
        $("btnDisconnect").classList.add("hidden");
        if (mode === "live" && $("usbPill").textContent === "connected") pill("disconnected", "idle");
    }

    if ("serial" in navigator) {
        navigator.serial.addEventListener("disconnect", function (e) {
            if (port && e.target === port) pill("cable unplugged", "bad");
        });
    }

    /* ---------- replay a saved log ---------- */
    function lineTimeMs(l) {
        var m;
        if ((m = /^[RE],(\d+),/.exec(l))) return +m[1];
        if ((m = /"t_us":(\d+)/.exec(l))) return +m[1] / 1000;
        return null;
    }

    function replay(text, name) {
        start("replay", "REPLAY · " + name);
        pill("replaying", "info");
        var lines = text.split(/\r?\n/), i = 0, lastT = null, SPEED = 4;
        function next() {
            if (mode !== "replay") return;
            if (i >= lines.length) { pill("replay finished", "idle"); return; }
            var t = lineTimeMs(lines[i]), wait = 0;
            if (t !== null) {
                if (lastT !== null && t > lastT) wait = Math.min(3000, (t - lastT) / SPEED);
                lastT = t;
            }
            timer = setTimeout(function () { feed(lines[i++]); next(); }, wait);
        }
        next();
    }

    /* ---------- demo ---------- */
    function demo() {
        start("demo", "DEMO · SYNTHETIC DATA");
        pill("demo running", "info");
        var d = window.ResonanceDemo.create(Date.now() & 0xffff);
        function tick() {
            if (mode !== "demo") return;
            d.step().forEach(feed);
            timer = setTimeout(tick, d.superframeMs / 2);   // 2x real time
        }
        tick();
    }

    function stop() {
        if (timer) { clearTimeout(timer); timer = null; }
        if (port) closePort();
        mode = "idle";
    }

    function save() {
        var blob = new Blob([capture.join("\n") + "\n"], { type: "text/plain" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "resonance_master_" + new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + ".txt";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    }

    $("btnConnect").addEventListener("click", connect);
    $("btnDisconnect").addEventListener("click", function () { stop(); pill("disconnected", "idle"); });
    $("btnReplay").addEventListener("click", function () { $("fileInput").click(); });
    $("fileInput").addEventListener("change", function (e) {
        var f = e.target.files[0];
        if (!f) return;
        f.text().then(function (t) { replay(t, f.name); });
        e.target.value = "";
    });
    $("btnDemo").addEventListener("click", demo);
    $("btnSave").addEventListener("click", save);
    document.addEventListener("dragover", function (e) { e.preventDefault(); });
    document.addEventListener("drop", function (e) {
        e.preventDefault();
        var f = e.dataTransfer.files[0];
        if (f) f.text().then(function (t) { replay(t, f.name); });
    });

    // ?demo=1 starts the demo at once (for a screen in a viva room)
    if (/[?&]demo=1/.test(location.search)) demo();

    setInterval(function () {
        View.render(st, Date.now(), label);
        var con = $("console");
        if (con.parentElement.open) con.textContent = consoleLines.join("\n");
    }, 250);

    window.ResonanceApp = { state: function () { return st; }, feed: feed, replay: replay, demo: demo };
})();
