/* Experimental prototype: adds Piper voices to window.speechSynthesis so the unmodified reader/engine can use them.
 * Voice files come from the upstream rhasspy/piper-voices repository. Not shipped. */
(function () {
  var ROOT = (document.currentScript.src || "").replace(/[^/]*$/, "");
  var native = window.speechSynthesis, NativeUtter = window.SpeechSynthesisUtterance;
  var PV = [
    { name: "Piper Alba", lang: "en-GB", altLangs: ["en-US"], voiceURI: "piper:en_GB-alba-medium", localService: true, default: false, optIn: true, sizeMB: 63, piperId: "en_GB-alba-medium", credit: "Voice data: Alba dataset, University of Edinburgh (datashare.ed.ac.uk/handle/10283/3270), licensed CC BY 4.0 per the voice model card. Fine-tuned from the Hi-Fi TTS reader 92 base voice (Cori Samuel, openslr.org/109), CC BY 4.0, per the same card." },
    { name: "Piper Siwis", lang: "fr-FR", voiceURI: "piper:fr_FR-siwis-medium", localService: true, default: false, optIn: true, sizeMB: 63, piperId: "fr_FR-siwis-medium", credit: "Voice data: SIWIS dataset, University of Edinburgh (datashare.is.ed.ac.uk/handle/10283/2353), licensed CC-BY 4.0 per the voice model card. Fine-tuned from the Hi-Fi TTS reader 92 base voice (Cori Samuel, openslr.org/109), CC BY 4.0, per the same card." }
    ,{ name: "Piper Lessac", lang: "en-US", voiceURI: "piper:en_US-lessac-high", localService: true, default: false, optIn: true, noRecommend: true, high: true, sizeMB: 114, piperId: "en_US-lessac-high", credit: "Voice data: Blizzard 2013 Lessac dataset (speaker Catherine \"Bobbie\" Byers), Voice Factory International and Lessac Technologies, cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/. Dataset licence: research and exploration only, no commercial use (see license.html there). Trained from scratch per the voice model card." }
    ,{ name: "Piper Ryan", lang: "en-US", voiceURI: "piper:en_US-ryan-high", localService: true, default: false, optIn: true, noRecommend: true, high: true, sizeMB: 121, piperId: "en_US-ryan-high", credit: "Voice data: RyanSpeech dataset (kaggle.com/datasets/roholazandie/ryanspeech), licensed CC BY-NC-SA 4.0 (creativecommons.org/licenses/by-nc-sa/4.0/) per the voice model card: non-commercial use only. Trained from scratch per the card." }
    ,{ name: "Piper LJSpeech", lang: "en-US", voiceURI: "piper:en_US-ljspeech-high", localService: true, default: false, optIn: true, noRecommend: true, high: true, sizeMB: 114, piperId: "en_US-ljspeech-high", credit: "Voice data: LJ Speech dataset (keithito.com/LJ-Speech-Dataset), public domain per the voice model card. Trained from scratch per the card." }
  ];
  var unlockCtx = function(){ if(!ctx) ctx = new AudioContext(); if(ctx.state==="suspended") ctx.resume(); };
  /* Unlock audio inside the user click/key gesture, before any synthesis finishes. */
  document.addEventListener("click", function () { try { unlockCtx(); } catch (e) {} }, true); document.addEventListener("keydown", function () { try { unlockCtx(); } catch (e) {} }, true);
  var EXPECT = { 'en_GB-alba-medium': [63221984, 6295, '1f9da809b6da1ef4190bb5dd6cce4f4af803274539e9cf9e0693085150bac3d7', 'ed4b1f015a8aae5eb26d4bdeed7b712c660f5698a0dd954aa6df9c8be60b900b'], 'fr_FR-siwis-medium': [63221984, 6369, 'b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef', '3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43'], 'en_US-lessac-high': [113895201, 4883, '4cabf7c3a638017137f34a1516522032d4fe3f38228a843cc9b764ddcbcd9e09', 'db42b97d9859f257bc1561b8ed980e7fb2398402050a74ddd6cbec931a92412f'], 'en_US-ryan-high': [120786792, 4166, 'b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca', 'c6d3b98f08315cb4bebf0d49d50fc4ff491b503c64b940cd3d5ca28543b48011'], 'en_US-ljspeech-high': [114199011, 4970, '5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a', '7e1f4634af596d83cca997fb7a931ba80b70f8a316a2655ee69c55365e0ace14'] }, allow = {}, okIds = {}; /* same sizes the worker checks; allow[id] is set only while the user's Download now is running */
  var sessions = {}, ctx = null, cur = null, gen = 0, paused = false;
    var P = { pf: { started: 0, discarded: 0 } };
  function ev() {}
  function Utter(text) { this.text = text; this.voice = null; this.lang = ""; this.rate = 1; this.pitch = 1; this.volume = 1; }
  function toNative(u) { var n = new NativeUtter(u.text); n.lang = u.lang; n.rate = u.rate; n.pitch = u.pitch; n.volume = u.volume; if (u.voice) n.voice = u.voice;
    ["onstart", "onend", "onerror", "onboundary"].forEach(function (k) { n[k] = function (e) { if (u[k]) u[k](e); }; }); return n; }
  var cache = null; P.pf = { hits: 0, misses: 0, discarded: 0, started: 0 };
  function getWav(id, text) {
    var key = id + "|" + text;
    if (cache && cache.key === key) { P.pf.hits++; var c = cache; cache = null; return c.p; }
    P.pf.misses++; return run(id, text);
  }
  var worker = null, wcb = {}, wid = 0, lastMsg = 0;
  /* ---- Piper download / progress / cancel line (test-only UI) ---- */
  var UI = (function () {
    var sel = null, box = null, txt, bar, bDl, bCx, bRm, det, dtx, lastSys = null, state = "none", loadedIds = {}, curName = "Piper", mb = function (n) { return (n / 1e6).toFixed(1); };
    function init() {
      sel = document.getElementById("voice"); if (!sel || box) return;
      var st = document.createElement("style"); st.textContent = "#piper-note{grid-column:1/-1;margin:.4rem 0;padding:.4rem .6rem;border:1px solid #888;border-radius:6px;font-size:.9rem}#piper-note[hidden],#piper-note [hidden]{display:none!important}#piper-note progress{width:100%;display:block;margin:.3rem 0}#piper-note>span{display:block;overflow-wrap:anywhere}#voice{text-overflow:ellipsis}#piper-note button{margin:.2rem .4rem .2rem 0;min-height:36px}"; document.head.appendChild(st);
      box = document.createElement("div"); box.id = "piper-note"; box.setAttribute("role", "status"); box.hidden = true;
      txt = document.createElement("span"); bar = document.createElement("progress"); bar.max = 100; bar.hidden = true;
      bDl = document.createElement("button"); bDl.textContent = "Download now"; bCx = document.createElement("button"); bCx.textContent = "Cancel"; bRm = document.createElement("button"); bRm.textContent = "Remove downloaded voice";
      det = document.createElement("details"); det.hidden = true; var dsum = document.createElement("summary"); dsum.textContent = "Voice credit and details"; dtx = document.createElement("div"); dtx.style.cssText = "margin:.3rem 0;overflow-wrap:anywhere"; det.appendChild(dsum); det.appendChild(dtx);
      box.appendChild(txt); box.appendChild(bar); box.appendChild(bDl); box.appendChild(bCx); box.appendChild(bRm); box.appendChild(det); bRm.onclick = function () { var v = piperVoice(); if (v) removeStored(v); };
      var ctl = document.getElementById("controls"); if (ctl && ctl.parentNode && ctl.contains(sel)) ctl.parentNode.insertBefore(box, ctl.nextSibling); /* page flow under the sticky player, so a long note never covers the text */ else { var anchor = document.getElementById("voice-notice") || sel.parentNode; anchor.parentNode.insertBefore(box, anchor.nextSibling); }
      bDl.onclick = function () { var v = piperVoice(); if (!v) return; startLoad(v); };
      bCx.onclick = function () { cancel(); };
      sel.addEventListener("change", onChange); sel.addEventListener("change", function () { var o = opt(); sel.title = o ? o.textContent : ""; });
      lastSys = null; var o0 = opt(); if (o0 && !isPiper() && /, local\)$/.test(o0.textContent)) lastSys = sel.value;
    }
    function opt() { return sel && sel.options[sel.selectedIndex]; }
    function isPiper() { var o = opt(); return !!(o && /^Piper /.test(o.textContent)); }
    function piperVoice() { var o = opt(); if (!o || !/^Piper /.test(o.textContent)) return null; return PV.filter(function (x) { return o.textContent.indexOf(x.name + " (") === 0; })[0] || null; }
    var noteSeq = 0;
    function show(m, o) { noteSeq++; box.hidden = false; txt.textContent = m; det.hidden = !(o && o.credit); if (o && o.credit) { dtx.textContent = o.credit; det.open = false; } bar.hidden = !(o && o.bar); bDl.hidden = !(o && o.dl); bCx.hidden = !(o && o.cx); bCx.textContent = (o && o.bar) ? "Cancel" : "Not now"; /* Cancel only while a download or load is running; otherwise the same button just declines Piper */ bRm.hidden = !(o && o.rm); }
    function opfs() { return navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle("piper", { create: true }); }); }
    function storedSize(id) { return opfs().then(function (d) { return d.getFileHandle(id + ".onnx").then(function (h) { return h.getFile(); }).then(function (f) { return f.size; }); }).catch(function () { return 0; }); }
    function fileSize(d, n) { return d.getFileHandle(n).then(function (h) { return h.getFile(); }).then(function (f) { return f.size; }).catch(function () { return -1; }); }
    var hashMemo = {};
    function sha256hex(buf) { return crypto.subtle.digest("SHA-256", buf).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }); }
    function hashFile(d, n) { return d.getFileHandle(n).then(function (h) { return h.getFile(); }).then(function (f) { var k = n + "|" + f.size + "|" + f.lastModified; if (!hashMemo[k]) hashMemo[k] = f.arrayBuffer().then(sha256hex); return hashMemo[k]; }); }
    /* "Downloaded" means: both files exist with the pinned sizes AND the pinned sha256 (a size match alone is not identity). */
    function storedOk(id) { var e = EXPECT[id]; if (!e) return Promise.resolve(false); return opfs().then(function (d) { return Promise.all([fileSize(d, id + ".onnx"), fileSize(d, id + ".onnx.json")]).then(function (z) { if (z[0] !== e[0] || z[1] !== e[1]) return false; return Promise.all([hashFile(d, id + ".onnx"), hashFile(d, id + ".onnx.json")]).then(function (h) { return h[0] === e[2] && h[1] === e[3]; }); }); }).catch(function () { return false; }); }
    function notStored(v) { if (!box) init(); if (!box) return; disposeAll(); state = "idle"; show(v.name + " is not downloaded (or the browser removed it). Nothing was fetched. Press Download now to download it again (about " + v.sizeMB + " MB), or choose another voice.", { dl: true, cx: true }); }
    function removeStored(v) { killWork(); return opfs().then(function (d) { return Promise.all([id1(d, v.piperId + ".onnx"), id1(d, v.piperId + ".onnx.json")]); }).then(function () { state = "idle"; show(v.name + " removed from this extension's browser storage.", { dl: true, cx: true }); P.removed = true; }, function (e) { show("Could not remove the stored voice (" + (e && e.message || e) + ").", {}); }); }
    function id1(d, n) { return d.removeEntry(n).catch(function () {}); }
    var prog = false;
    function setSel(v) { prog = true; try { sel.value = v; sel.dispatchEvent(new Event("change")); } finally { prog = false; } }
    function revert() { if (lastSys != null) { if (sel.value !== lastSys) setSel(lastSys); return "restored"; } if (!sel.querySelector('option[value=""]')) { var ph = document.createElement("option"); ph.value = ""; ph.textContent = "Choose a voice"; sel.insertBefore(ph, sel.firstChild); } setSel(""); return "none"; }
    function after(r) { return r === "restored" ? "Switched back to " + sysName() + ". Press Play to continue." : "Pick a voice to continue."; }
    function sysName() { var o = sel.options[sel.selectedIndex]; return o ? o.textContent.replace(/ \([a-z]{2,3}(-[A-Za-z0-9-]+)?, (local|online)\)$/i, "") : "the system voice"; }
    function onChange() {
      if (!isPiper()) { if (!prog && sel.value !== "") lastSys = sel.value; state = "none"; box.hidden = true; if (!busy()) disposeAll(); return; }
      var v = piperVoice(); curName = v.name;
      if (loadedIds[v.piperId]) { state = "ready"; show(v.name + " is loaded.", { rm: true }); return; }
      state = "idle"; show(v.name + ": about " + v.sizeMB + " MB" + (v.high ? ", high-quality (larger, slower to start, may pause on slower computers)" : "") + ", downloaded from huggingface.co and kept in this extension's browser storage; you can remove it here.", { dl: true, cx: true, credit: v.credit });
      Promise.all([storedSize(v.piperId), storedOk(v.piperId)]).then(function (z) { var n = z[0]; if (!n || state !== "idle" || !isPiper()) return; if (z[1]) { show(v.name + " is stored in this extension's browser storage (" + mb(n) + " MB).", { dl: false, cx: true, rm: true }); P.storedMB = mb(n); } else { show(v.name + ": the stored copy (" + mb(n) + " MB) does not match the expected file (wrong size or checksum), so it will not be used. Nothing was fetched. Press Download now to replace it (about " + v.sizeMB + " MB), or remove it.", { dl: true, cx: true, rm: true }); P.wrongSize = mb(n); } });
    }
    function startLoad(v) {
      allow[v.piperId] = 1; state = "loading"; show("Downloading " + v.name + "...", { bar: true, cx: true }); bar.removeAttribute("value");
      return wload(v.piperId).then(function () { loadedIds[v.piperId] = true; if (state === "loading") { state = "ready"; show(v.name + " is loaded.", { rm: true }); } }, function (e) { if (e && e.message === "stale") return; fail("Could not download " + v.name + " (" + (e && e.message || e) + ")."); }).then(function () { delete allow[v.piperId]; });
    }
    function progress(p) { if (!box) init(); if (!box) return; if (state !== "loading") { state = "loading"; show("Downloading " + curName + "...", { bar: true, cx: true }); }
      if (p.total) { bar.max = p.total; bar.value = p.loaded; txt.textContent = "Downloading " + curName + "... " + mb(p.loaded) + " of " + mb(p.total) + " MB"; P.dl = { loaded: p.loaded, total: p.total }; } else { txt.textContent = "Downloading " + curName + "... " + mb(p.loaded) + " MB"; } }
    function ready() { if (box && state === "loading") { state = "ready"; var v = piperVoice(); if (v) loadedIds[v.piperId] = true; show(curName + " is loaded.", { rm: true }); } }
    function fail(m) { m = String(m).replace(/[.\s]+$/, ""); if (!box) init(); disposeAll(); state = "error"; var r = revert(); show(m + ". " + after(r), {}); P.lastFail = m; }
    function cancel() { var was = state, pv = was === "loading" ? piperVoice() : null; killWork(); state = "cancelled"; var r = revert(); show((was === "loading" ? "Download cancelled. " : "Piper not used. ") + after(r), {});
      /* A Cancel that lands after the file was fully downloaded and verified (the voice was only starting up) leaves a valid stored copy: say so instead of implying nothing was kept. The copy is not deleted and Piper is still not used. */
      var shown = box ? box.textContent : null, seq = noteSeq;
      /* Checked at once and again twice shortly after: a Cancel that lands while the worker is still finishing its save can leave the complete file only a moment later (seen in Firefox at about 1.5 s). Only an unchanged note is replaced. */
      var late = function () { storedOk(pv.piperId).then(function (ok) { if (ok && box && noteSeq === seq && box.textContent === shown) show(pv.name + " had already finished downloading and is kept in this extension's browser storage, but it is not being used. " + after(r), {}); }, function () {}); };
      if (pv && shown != null) { late(); setTimeout(late, 3000); setTimeout(late, 9000); } }
    function killWork() { allow = {}; okIds = {}; if (worker) { worker.terminate(); worker = null; } var w = wcb; wcb = {}; Object.keys(w).forEach(function (k) { w[k].rej(new Error("stale")); }); killPending(); loadedIds = {}; }
    function disposeAll() { killWork(); }
    function busy() { return !!cur || running || waiting.length; }
    document.addEventListener("DOMContentLoaded", init); setTimeout(init, 500); setTimeout(function () { init(); if (sel && isPiper()) onChange(); }, 1500);
    return { stored: storedOk, notStored: notStored, progress: progress, ready: ready, fail: fail, cancel: cancel, init: init, disposeIfPiperUnused: function () { if (worker) disposeAll(); }, setName: function (n) { curName = n; } };
  })();

  function wpredict(id, text, loadOnly) {
    if (!worker) { worker = new Worker(ROOT + "worker.js"); worker.onmessage = function (e) { lastMsg = Date.now(); var m = e.data; if (m.ready) return; if (m.prog) { UI.progress(m.prog); return; } var cb = wcb[m.id]; delete wcb[m.id]; if (!cb) return; if (m.error) cb.rej(new Error(m.error)); else if (m.loaded) { P.loadInfo = { ms: m.ms, res: m.res }; cb.res(true); } else { P.pf.workerMs = m.ms; cb.res(new Blob([m.ab], { type: "audio/wav" })); } }; worker.onerror = function (e) { P.workerError = String(e.message || e); var w = wcb; wcb = {}; Object.keys(w).forEach(function (k) { w[k].rej(new Error("worker error: " + (e.message || "unknown"))); }); UI.fail("The Piper worker stopped (" + (e.message || "unknown error") + ")."); }; }
    return new Promise(function (res, rej) { var k = ++wid; wcb[k] = { res: res, rej: rej }; lastMsg = Date.now(); var lim = (loadOnly ? 30000 : 30000 + 120 * String(text || "").length), t = setInterval(function () { if (!wcb[k]) { clearInterval(t); return; } if (Date.now() - lastMsg > lim) { clearInterval(t); var c = wcb[k]; delete wcb[k]; c.rej(new Error(loadOnly ? "the download stopped, no data received" : "the voice engine stopped responding")); } }, 250); worker.postMessage({ id: k, voiceId: id, text: text, type: loadOnly ? "load" : "predict" }); }).then(function (r) { if (loadOnly) return r; UI.ready(); return r; });
  }
  function wload(id) { return wpredict(id, "", true); }
  /* Latest-wins scheduler: at most one running synthesis plus the jobs still wanted (speak + one prefetch). Cancel drops every waiting job at once. */
  var waiting = [], running = false, epoch = 0;
  function pump() {
    if (running || !waiting.length) return;
    var idx = waiting.findIndex(function (j) { return !j.prefetch; }); if (idx < 0) idx = 0;
    var job = waiting.splice(idx, 1)[0]; running = true; var myEpoch = epoch; P.pf.ran = (P.pf.ran || 0) + 1;
    gateId(job.id).then(function () { return wpredict(job.id, job.text); }).then(function (r) { okIds[job.id] = 1; return r; }).then(job.res, function (e) { delete okIds[job.id]; job.rej(e); }).then(function () { if (myEpoch === epoch) { running = false; pump(); } }, function () { if (myEpoch === epoch) { running = false; pump(); } });
  }
  function run(id, text, isPrefetch) {
    return new Promise(function (res, rej) {
      if (isPrefetch) waiting = waiting.filter(function (j) { if (j.prefetch) { j.rej(new Error("stale")); P.pf.dropped = (P.pf.dropped || 0) + 1; return false; } return true; });
      waiting.push({ id: id, text: text, prefetch: !!isPrefetch, res: res, rej: rej });
      P.pf.maxWaiting = Math.max(P.pf.maxWaiting || 0, waiting.length); pump();
    });
  }
  /* Cancel: a synthesis already running in the worker cannot be interrupted, so cancel asks the browser to terminate the worker. In tests, CPU activity continued for about 2 seconds after cancel before the threads were gone. The next job starts a new worker and reloads the stored model. */
  function abortRunning() { if (!running) return; epoch++; running = false; if (worker) { try { worker.terminate(); } catch (e) {} worker = null; } var w = wcb; wcb = {}; Object.keys(w).forEach(function (k) { w[k].rej(new Error("stale")); }); sessions = {}; P.pf.aborted = (P.pf.aborted || 0) + 1; ev("abort-running"); }
  function killPending() { var w = waiting; waiting = []; w.forEach(function (j) { j.rej(new Error("stale")); }); P.pf.skipped = (P.pf.skipped || 0) + w.length; }
  var piperDispose = function () { if (worker) { worker.terminate(); worker = null; } sessions = {}; cache = null; killPending(); if (ctx) { ctx.close(); ctx = null; } };
  /* The look-ahead for sentence N+1 is registered only after speak(N) has taken its own audio (cache hit or its job queued). Registered earlier it replaced the one cache slot, so the audio just prefetched for N was thrown away and every sentence was synthesized twice. */
  var awaitingGet = false, pendingPf = null;
  function flushPf() { awaitingGet = false; var p = pendingPf; pendingPf = null; if (p) doPrefetch(p.text, p.voice); }
  function prefetch(text, voice) { if (awaitingGet) { pendingPf = { text: text, voice: voice }; return; } doPrefetch(text, voice); }
  function doPrefetch(text, voice) { if (!voice || !voice.piperId) return; var key = voice.piperId + "|" + text; if (cache && cache.key === key) return; P.pf.started++; var mine = { key: key, p: run(voice.piperId, text, true) }; cache = mine; mine.p.then(function () { if (cache !== mine) P.pf.discarded++; }, function () {}); }
  /* Never download implicitly: speaking needs the model already stored with the expected sizes, unless the user's Download now is running. */
  function gateId(id) { if (allow[id] || okIds[id]) return Promise.resolve(); return UI.stored(id).then(function (ok) { if (!ok) { var v = PV.filter(function (x) { return x.piperId === id; })[0]; if (v) UI.notStored(v); throw new Error("notstored"); } }); }
  function gate(v) { return gateId(v.piperId); }
  var synth = {
    getVoices: function () { return native.getVoices().concat(PV); },
    speak: function (u) {
      if (!u.voice || !u.voice.piperId) { UI.disposeIfPiperUnused(); return native.speak(toNative(u)); } UI.setName(u.voice.name);
      awaitingGet = true; pendingPf = null; var my = ++gen; cur = { u: u, my: my, src: null }; var t0 = performance.now(); ev("speak", u.text.slice(0, 30) + "|r=" + u.rate);
      gate(u.voice).then(function () { var p = getWav(u.voice.piperId, u.text); flushPf(); return p; }).then(function (wav) {
        if (my !== gen) return; 
        return wav.arrayBuffer().then(function (ab) { ctx = ctx || new AudioContext(); return ctx.decodeAudioData(ab); }).then(function (buf) {
          if (my !== gen) return; var src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = u.rate || 1; src.connect(ctx.destination); cur.src = src;
          P.lastDur = buf.duration; src.onended = function () { if (my !== gen || paused) return; ev("end"); cur = null; if (u.onend) u.onend({}); };
          var go = ctx.state === "suspended" && !paused ? ctx.resume() : Promise.resolve(); P.ctxAtStart = ctx.state; if (paused) { ctx.suspend(); } src.start(); ev("start", { dur: buf.duration }); if (u.onstart) u.onstart({});
        });
      }).catch(function (e) { if (my === gen) { awaitingGet = false; pendingPf = null; } if (e && e.message === "notstored") { if (u.onerror) u.onerror({ error: "piper-failed" }); return; } if (e && e.message === "stale") return; UI.fail("Piper stopped: " + String(e && e.message || e).slice(0, 80) + "."); ev("error", String(e && e.message || e)); if (u.onerror) u.onerror({ error: "piper-failed" }); });
    },
    prefetch: prefetch,
    piperStored: function (v) { return v && v.piperId ? UI.stored(v.piperId) : Promise.resolve(false); },
    cancel: function () { native.cancel(); awaitingGet = false; pendingPf = null; cache = null; killPending(); abortRunning(); gen++; if (cur && cur.src) { try { cur.src.onended = null; cur.src.stop(); } catch (e) {} } cur = null; paused = false; if (ctx && ctx.state === "suspended") ctx.resume(); ev("cancel"); },
    pause: function () { native.pause(); if (cur) { paused = true; if (ctx) ctx.suspend(); ev("pause"); } },
    resume: function () { native.resume(); if (paused) { paused = false; if (ctx) ctx.resume(); ev("resume"); } },
    get speaking() { return !!cur || native.speaking; }, get pending() { return native.pending; }, get paused() { return paused || native.paused; },
    addEventListener: function () { return native.addEventListener.apply(native, arguments); }, removeEventListener: function () { return native.removeEventListener.apply(native, arguments); }
  };
  Object.defineProperty(synth, "onvoiceschanged", { get: function () { return native.onvoiceschanged; }, set: function (f) { native.onvoiceschanged = f; } });
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = Utter;
})();

