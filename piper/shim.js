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
    ,{ name: "Piper LJSpeech", lang: "en-US", voiceURI: "piper:en_US-ljspeech-high", localService: true, default: false, optIn: true, high: true, sizeMB: 114, piperId: "en_US-ljspeech-high", credit: "Voice data: LJ Speech dataset (keithito.com/LJ-Speech-Dataset), public domain per the voice model card. Trained from scratch per the card." }
  ];
  /* Context promises are caught on purpose: a release closes the context, and a resume or suspend that
     was still pending then rejects with InvalidStateError. That is expected noise, not a failure. */
  var quiet = function (p) { if (p && typeof p.catch === "function") p.catch(function () {}); return p; };
  var unlockCtx = function(){ if(!ctx) ctx = new AudioContext(); if(ctx.state==="suspended") quiet(ctx.resume()); };
  /* Unlock audio inside the user click/key gesture, before any synthesis finishes. */
  document.addEventListener("click", function () { try { unlockCtx(); } catch (e) {} }, true); document.addEventListener("keydown", function () { try { unlockCtx(); } catch (e) {} }, true);
  var EXPECT = { 'en_GB-alba-medium': [63221984, 6295, '1f9da809b6da1ef4190bb5dd6cce4f4af803274539e9cf9e0693085150bac3d7', 'ed4b1f015a8aae5eb26d4bdeed7b712c660f5698a0dd954aa6df9c8be60b900b'], 'fr_FR-siwis-medium': [63221984, 6369, 'b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef', '3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43'], 'en_US-lessac-high': [113895201, 4883, '4cabf7c3a638017137f34a1516522032d4fe3f38228a843cc9b764ddcbcd9e09', 'db42b97d9859f257bc1561b8ed980e7fb2398402050a74ddd6cbec931a92412f'], 'en_US-ryan-high': [120786792, 4166, 'b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca', 'c6d3b98f08315cb4bebf0d49d50fc4ff491b503c64b940cd3d5ca28543b48011'], 'en_US-ljspeech-high': [114199011, 4970, '5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a', '7e1f4634af596d83cca997fb7a931ba80b70f8a316a2655ee69c55365e0ace14'] }, EXPECT_ALT = { "en_US-ljspeech-high": [[38911108, "53dd5f3ebfb46ff26e43ff14ee5a871cf55c7d5ebfdfb034621bbda7368e12e5"]] }, allow = {}, okIds = {}, residentGen = 0, residentOk = {}; /* same sizes the worker checks; allow[id] is set only while the user's Download now is running */
  /* A voice shipped inside the extension package (piper/voices/, listed in packaged.js) is available with no download; any other voice downloads only when the user presses Download now. OPFS copies left by older builds are still used when present. */ function isPackaged(id) { return !!(window.PIPER_PACKAGED && window.PIPER_PACKAGED[id]); } /* build-time list (piper/packaged.js): only voices actually shipped inside this package */
  var sessions = {}, ctx = null, cur = null, gen = 0, paused = false, releasedPaused = null;
    var P = { pf: { started: 0, discarded: 0 } };
  function ev() {}
  P.lifecycle = { duplicateLifecycleEvent: 0, staleChunkDropped: 0, pausedPlayBlocked: 0, unexpectedChunkIdx: 0, starts: 0, ends: 0, errors: 0 };
  function Utter(text) { this.text = text; this.voice = null; this.lang = ""; this.rate = 1; this.pitch = 1; this.volume = 1; }
  function toNative(u) { var n = new NativeUtter(u.text); n.lang = u.lang; n.rate = u.rate; n.pitch = u.pitch; n.volume = u.volume; if (u.voice) n.voice = u.voice;
    ["onstart", "onend", "onerror", "onboundary"].forEach(function (k) { n[k] = function (e) { if (u[k]) u[k](e); }; }); return n; }
  /* Candidate (scratch): bounded FIFO look-ahead cache. cache holds at most LOOKAHEAD entries {key, p, job}, in look-ahead order; the first entry with a matching key is consumed (duplicate texts keep their own entry). */
  var LOOKAHEAD = 3, cache = []; P.pf = { hits: 0, misses: 0, discarded: 0, started: 0, maxCache: 0 };
  /* Preload the stored voice when a document renders, so the first Play does not pay the
     cold model load; drop it again once the tab has been hidden long enough. */
  /* Shipping behaviour: preload when a document renders in a visible tab; drop the resident
     model after DROP_MS hidden; re-preload on visible only if this tab has already played.
     ?pdrop=<seconds> exists only so the drop window can be exercised without waiting five
     minutes in a test; with no query string the shipping values are what you get. */
  var DROP_MS = (function () { try { var m = /[?&]pdrop=(\d+)/.exec(location.search || ""); return m ? +m[1] * 1000 : 300000; } catch (e) { return 300000; } })();
  var hasPlayed = false;
  window.__shimClearCache = function () { cache = []; };
  /* Finished-audio store (design choice, in memory only): decoded audio keyed by voiceId|text, kept across Stop/Play/Replay. LRU, bounded by entry count and decoded bytes; a voice's entries are cleared when that voice is removed, all on dispose. Audio is rate independent, so a replay applies the current rate. */
  var DONE_MAX = 16, DONE_BYTES = 24 * 1024 * 1024, done = new Map(), doneBytes = 0;
  function doneTrim() { while (done.size > DONE_MAX || doneBytes > DONE_BYTES) { var k = done.keys().next().value; if (k === undefined) break; dropDoneParent(k); } }
  function doneGet(key) { var e = done.get(key); if (e) { var pk = parentKey(key); Array.from(done.keys()).forEach(function (k) { if (parentKey(k) === pk) { var v = done.get(k); done.delete(k); done.set(k, v); } }); } return e; }
  function decodeBlob(blob) { return blob.arrayBuffer().then(function (ab) { ctx = ctx || new AudioContext(); return ctx.decodeAudioData(ab).then(function (b) { return { buf: b, bytes: b && b.length ? b.length * 4 * (b.numberOfChannels || 1) : ab.byteLength * 2 }; }); }); }
  function doneAdd(key, blob, parent) { var old = done.get(key); if (old) doneBytes -= old.bytes || 0; var e = { parentKey: parent || key, blob: blob, bytes: 0, p: null }; done.delete(key); done.set(key, e);
    e.p = decodeBlob(blob).then(function (r) { e.bytes = r.bytes; if (done.get(key) === e) { doneBytes += e.bytes; doneTrim(); } return r.buf; }, function (err) { if (done.get(key) === e) done.delete(key); throw err; });
    e.p.catch(function () {}); doneTrim(); return e; }
  function getBuf(key, blob) { var e = doneGet(key); if (e && e.blob === blob) return e.p; return decodeBlob(blob).then(function (r) { return r.buf; }); }
  /* "Preparing audio" indicator (design choice: 400 ms delay, text only, existing shim file). Shown only while a Piper sentence is still waiting on synthesis; hidden when its audio starts, on Stop, on error, or when a native voice speaks. State is mirrored in P.wait for tests. */
  var WAIT_MS = 400, waitT = 0, waitOn = false; P.wait = { on: false, shows: 0, hides: 0 };
  function waitStop() { if (waitT) { clearTimeout(waitT); waitT = 0; } if (waitOn) { waitOn = false; P.wait.on = false; P.wait.hides++; try { UI.wait(false); } catch (e) {} } }
  function waitStart(my) { waitStop(); waitT = setTimeout(function () { waitT = 0; if (my === gen && cur && !cur.src) { waitOn = true; P.wait.on = true; P.wait.shows++; try { UI.wait(true); } catch (e) {} } }, WAIT_MS); }
  window.__shimClearDone = function (id) { if (!id) { done.clear(); doneBytes = 0; return; } Array.from(done.keys()).forEach(function (k) { if ((function () { try { return JSON.parse(k)[1] === id; } catch(e) { return false; } })()) { doneBytes -= done.get(k).bytes || 0; done.delete(k); } }); };
  /* Candidate d10 (scratch): clause split of very long sentences. A Piper utterance longer than SPLIT_MIN chars is synthesized and played as two parts cut at a clause boundary (, ; : or a spaced dash). Highlight and sentence index are unchanged: one onstart (first part) and one onend (last part). */
  /* A synthesis part is capped at PART_CAP characters: the cut goes at a clause boundary (, ; : or a spaced
     dash) at or before the cap when one exists, and at the last space before the cap otherwise. Measured on the
     bench document, the longest single pause is one long part following one short sentence, so the cap is what
     bounds the worst case: a part of PART_CAP characters synthesises in about 210 ms + 69 ms per character. */
  var PART_CAP = 30, PART_MIN = 10;
  function splitClause(text) {
    if (typeof text !== "string" || text.length <= PART_CAP) return [text];
    var out = [], rest = text;
    while (rest.length > PART_CAP) {
      var re = /[,;:]\s+|\s[\u2013\u2014-]\s/g, m, best = -1;
      while ((m = re.exec(rest))) { var k = m.index + m[0].length; if (k < PART_MIN) continue; if (k > PART_CAP) break; best = k; }
      if (best < 0) { var sp = rest.lastIndexOf(" ", PART_CAP); best = sp >= PART_MIN ? sp + 1 : -1; }
      if (best < 0 || best >= rest.length) break;
      var a = rest.slice(0, best), b = rest.slice(best);
      if (!a.trim() || !b.trim()) break;
      out.push(a); rest = b;
    }
    if (rest) out.push(rest);
    return out.length ? out : [text];
  }
  function expandTexts(texts) { var out = []; (texts || []).forEach(function (t) { if (t && typeof t === "object") { out.push(t); return; } var parts = splitClause(t); parts.forEach(function (x, i) { out.push(parts.length === 1 ? x.trim() : { text: x.trim(), parent: t, idx: i }); }); }); return out; }
  function itemText(t) { return t && typeof t === "object" ? t.text : t; }
  function itemKey(id, t) { return JSON.stringify(t && typeof t === "object" ? ["split", id, t.parent, t.idx] : ["whole", id, t]); }
  function parentKey(k) { var e = done.get(k); return e && e.parentKey || k; }
  function dropDoneParent(k) { var pk = parentKey(k); Array.from(done.keys()).forEach(function (dk) { if (parentKey(dk) === pk) { doneBytes -= done.get(dk).bytes || 0; done.delete(dk); } }); }

  window.__shimSplit = splitClause;
  function getWav(id, text) {
    var key = itemKey(id, text), i = -1;
    for (var k = 0; k < cache.length; k++) if (cache[k].key === key) { i = k; break; }
    if (i >= 0) { P.pf.hits++; var c = cache.splice(i, 1)[0]; if (c.job && c.job.job) c.job.job.prefetch = false; if (!running) pump(); return c.p; }
    var de = doneGet(key); if (de) { P.pf.storeHits = (P.pf.storeHits || 0) + 1; if (!running) pump(); /* kept waiting jobs left idle by an abort start now */ return Promise.resolve(de.blob); }
    if (running && runJob && runJob.id === id && runJob.key === key) { P.pf.joined = (P.pf.joined || 0) + 1; return new Promise(function (res, rej) { (runJob.extra = runJob.extra || []).push({ res: res, rej: rej }); }); } /* the same text is already being synthesized: wait for it instead of starting a second job */
    P.pf.misses++; return run(id, text);
  }
  var worker = null, wcb = {}, wid = 0, lastMsg = 0;
  /* ---- Piper download / progress / cancel line (test-only UI) ---- */
  var UI = (function () {
    var sel = null, box = null, txt, bar, bDl, bCx, bRm, det, dtx, lastSys = null, state = "none", loadedIds = {}, curName = "Piper", loadName = "", loadId = "", mb = function (n) { return (n / 1e6).toFixed(1); };
    function init() {
      sel = document.getElementById("voice"); if (!sel || box) return;
      var st = document.createElement("style"); st.textContent = "#piper-note{grid-column:1/-1;margin:.4rem 0;padding:10px 12px;border:1px solid var(--border-subtle,#DCE3E3);border-left:3px solid var(--accent-fg,#8C6D1F);border-radius:10px;background:var(--bg-surface,#FFFFFF);color:var(--text-primary,#131A1B);box-shadow:0 1px 2px rgba(15,25,25,.06);font-size:.8125rem;line-height:1.38}#piper-note[hidden],#piper-note [hidden]{display:none!important}#piper-note.credit-only{border:none;background:transparent;box-shadow:none;padding:0;margin:.2rem 0}#piper-note progress{width:100%;display:block;margin:.3rem 0;accent-color:#DEA93A}#piper-note>span{display:block;overflow-wrap:anywhere}#voice{text-overflow:ellipsis}#piper-note button{margin:.4rem .4rem 0 0;min-height:34px;padding:0 12px;border-radius:6px;border:1px solid var(--border-control,#839294);background:var(--bg-surface,#FFFFFF);color:var(--text-primary,#131A1B);font-size:.8125rem;font-weight:500;cursor:pointer}#piper-note button:hover{background:var(--bg-surface-hover,#E3E9E9)}#piper-note details{margin-top:.4rem;color:var(--text-secondary,#4B585B);font-size:.75rem}#piper-wait{position:fixed;right:12px;bottom:12px;z-index:2147483647;padding:10px 12px;background:var(--bg-surface-elevated,#FFFFFF);color:var(--text-primary,#131A1B);border:1px solid var(--border-subtle,#DCE3E3);border-radius:10px;font-size:.8125rem;font-weight:500;box-shadow:0 8px 24px rgba(15,25,25,.14),0 2px 6px rgba(15,25,25,.08)}#piper-wait[hidden]{display:none!important}@media (prefers-color-scheme:dark){#piper-wait{box-shadow:0 10px 28px rgba(0,0,0,.6)}}"; document.head.appendChild(st);
      box = document.createElement("div"); box.id = "piper-note"; box.setAttribute("role", "status"); box.hidden = true;
      txt = document.createElement("span"); bar = document.createElement("progress"); bar.max = 100; bar.hidden = true;
      bDl = document.createElement("button"); bDl.textContent = "Download now"; bCx = document.createElement("button"); bCx.textContent = "Cancel"; bRm = document.createElement("button"); bRm.textContent = "Remove downloaded voice";
      det = document.createElement("details"); det.hidden = true; var dsum = document.createElement("summary"); dsum.textContent = "Voice credit and details"; dtx = document.createElement("div"); dtx.style.cssText = "margin:.3rem 0;overflow-wrap:anywhere"; det.appendChild(dsum); det.appendChild(dtx);
      box.appendChild(txt); box.appendChild(bar); box.appendChild(bDl); box.appendChild(bCx); box.appendChild(bRm); box.appendChild(det); bRm.onclick = function () { var v = piperVoice(); if (v) removeStored(v); };
      var ctl = document.getElementById("controls"); if (ctl && ctl.parentNode && ctl.contains(sel)) ctl.parentNode.insertBefore(box, ctl.nextSibling); /* page flow under the sticky player, so a long note never covers the text */ else { var anchor = document.getElementById("voice-notice") || sel.parentNode; anchor.parentNode.insertBefore(box, anchor.nextSibling); }
      bDl.onclick = function () { var v = piperVoice(); if (!v) return; startLoad(v); };
      bCx.onclick = function () { cancel(); };
      sel.addEventListener("change", onChange); sel.addEventListener("change", function () { var o = opt(); sel.title = o ? o.textContent : ""; });
      function doPreload() {
        if (window.__preloadFired) return;
        window.__preloadFired = true;
        var pids = Object.keys(EXPECT || {}), pi = 0;
        (function pnext() {
          if (pi >= pids.length) return;
          var pid2 = pids[pi++];
          verifyResident(pid2).then(function (alive) { return alive ? storedOk(pid2) : false; }).then(function (ok) {
            if (!ok) { pnext(); return; }
            wload(pid2).then(function () { loadedIds[pid2] = true; }, function () {});
          }, pnext);
        })();
      }
      function armVisiblePreload() {
        if (window.__visArmed) return;
        window.__visArmed = true;
        var h = function () {
          if (document.visibilityState !== "visible") return;
          document.removeEventListener("visibilitychange", h); window.__visArmed = false;
          try { doPreload(); } catch (e) {}
        };
        document.addEventListener("visibilitychange", h);
      }
      window.addEventListener("ra-doc-loaded", function () {
        if (document.visibilityState !== "visible") { armVisiblePreload(); return; }
        try { doPreload(); } catch (e) {}
      });
      /* Drop the resident model after the tab has been hidden for DROP_MS.
         Never while playing or synthesizing, and never with work queued. A paused tab is
         released too: the teardown stops the paused sentence cleanly, so nothing is left
         holding the model and the next Play starts a fresh one. */
      {
        var dropTimer = null;
        var cancelDrop = function () { if (dropTimer) { clearTimeout(dropTimer); dropTimer = null; } };
        /* A paused sentence is not work in flight. While paused, cur is still set and the look-ahead may
           still hold a worker call, so a paused tab is not busy at all: releasing it is the point, and the
           teardown in piperDispose stops the sentence cleanly and rejects anything still waiting. */
        var busyNow = function () {
          if (paused) return false;
          return !!(cur || running || (waiting && waiting.length > 0) || (wcb && Object.keys(wcb).length > 0));
        };
        var dropModel = function () {
          if (busyNow()) return false;                     /* re-checked at fire time, not only at hide time */
          try { piperDispose(); } catch (e) {}             /* ORT session, worker, cache, queued jobs, audio context */
          loadedIds = {}; okIds = {}; residentGen++; residentOk = {};   /* the panel must stop claiming the voice is loaded */
          var w = wcb; wcb = {};                           /* nothing may hang on a worker that is gone */
          Object.keys(w).forEach(function (k) { try { w[k].rej(new Error("stale")); } catch (e) {} });
          window.__preloadFired = false;                   /* so a later visible tab can preload again */
         
          state = "idle"; if (box) { try { box.hidden = true; } catch (e) {} }
          return true;
        };
        /* Arming is never conditional: a tab hidden while its preload is still in flight must
           still get a timer, or it keeps its model for the life of the session. The fire-time
           guard decides whether to drop or to wait another window. */
        var armDrop = function () {
          cancelDrop();
          dropTimer = setTimeout(fireDrop, DROP_MS);
        };
        var fireDrop = function () {
          dropTimer = null;
          if (document.visibilityState === "visible") return;
          if (busyNow()) { armDrop(); return; }        /* still playing or synthesizing: keep the intent */
          try { dropModel(); } catch (e) {}
        };
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") {
            cancelDrop();
            if (!worker && hasPlayed && !busyNow()) { window.__preloadFired = false; try { doPreload(); } catch (e) {} }
            return;
          }
          armDrop();
        });
      }
      lastSys = null; var o0 = opt(); if (o0 && !isPiper() && /, local\)$/.test(o0.textContent)) lastSys = sel.value;
    }
    function opt() { return sel && sel.options[sel.selectedIndex]; }
    function isPiper() { var o = opt(); return !!(o && /^Piper /.test(o.textContent)); }
    function piperVoice() { var o = opt(); if (!o || !/^Piper /.test(o.textContent)) return null; return PV.filter(function (x) { return o.textContent.indexOf(x.name + " (") === 0; })[0] || null; }
    var noteSeq = 0;
    function show(m, o) { noteSeq++; box.hidden = false; box.classList.toggle("credit-only", !!(o && o.creditOnly)); txt.hidden = !!(o && o.creditOnly); txt.textContent = m; det.hidden = !(o && o.credit); if (o && o.credit) { dtx.textContent = o.credit; det.open = false; } bar.hidden = !(o && o.bar); bDl.hidden = !(o && o.dl); bCx.hidden = !(o && o.cx); bCx.textContent = (o && o.bar) ? "Cancel" : "Not now"; /* Cancel only while a download or load is running; otherwise the same button just declines Piper */ bRm.hidden = !(o && o.rm); }
    function showCreditOnly(v) { show("", { credit: v.credit, creditOnly: true }); }
    function opfs() { return navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle("piper", { create: true }); }); }
    /* Residency is established where a model is loaded, not per sentence: one stat, memoized
       against a generation counter that the drop and remove paths bump. */
    function verifyResident(id) {
      if (residentOk[id] === residentGen) return Promise.resolve(true);
      var g = residentGen;
      var wasResident = !!okIds[id];
      return storedSize(id).then(function (sz) {
        if (sz > 0) { residentOk[id] = g; return true; }
        if (wasResident) {                       /* only a voice we believed was loaded can be "lost" */
          delete okIds[id]; loadedIds[id] = false;
        }
        residentOk[id] = -1;
        return false;
      });
    }
    function storedSize(id) { return opfs().then(function (d) { return d.getFileHandle(id + ".onnx").then(function (h) { return h.getFile(); }).then(function (f) { return f.size; }); }).catch(function () { return 0; }); }
    function fileSize(d, n) { return d.getFileHandle(n).then(function (h) { return h.getFile(); }).then(function (f) { return f.size; }).catch(function () { return -1; }); }
    var hashMemo = {};
    function sha256hex(buf) { return crypto.subtle.digest("SHA-256", buf).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }); }
    function hashFile(d, n) { return d.getFileHandle(n).then(function (h) { return h.getFile(); }).then(function (f) { var k = n + "|" + f.size + "|" + f.lastModified; if (!hashMemo[k]) hashMemo[k] = f.arrayBuffer().then(sha256hex); return hashMemo[k]; }); }
    /* "Downloaded" means: both files exist with the pinned sizes AND the pinned sha256 (a size match alone is not identity). */
    function storedOk(id) { var e = EXPECT[id]; if (!e) return Promise.resolve(false); return opfs().then(function (d) { return Promise.all([fileSize(d, id + ".onnx"), fileSize(d, id + ".onnx.json")]).then(function (z) { if (z[1] !== e[1]) return false; var c = [[e[0], e[2]]].concat((EXPECT_ALT[id] || []).map(function (a) { return [a[0], a[1]]; })).filter(function (x) { return x[0] === z[0]; })[0]; if (!c) return false; return Promise.all([hashFile(d, id + ".onnx"), hashFile(d, id + ".onnx.json")]).then(function (h) { return h[0] === c[1] && h[1] === e[3]; }); }); }).catch(function () { return false; }); }
    function crashNoteText(v, reason) { return v.name + " could not start: the Piper worker stopped (" + reason + "). Nothing was downloaded. Choose another voice, or reload this page and try again."; }
    function notStored(v) { if (!box) init(); if (!box) return; disposeAll(); state = "idle"; if (P.workerError) { show(crashNoteText(v, P.workerError), { cx: true }); return; } var smb = (EXPECT_ALT[v.piperId] && EXPECT_ALT[v.piperId][0] && EXPECT_ALT[v.piperId][0][0]) ? Math.round(EXPECT_ALT[v.piperId][0][0] / 1e6) : v.sizeMB; show(v.name + " runs on this device but is not downloaded yet (about " + smb + " MB). Nothing was fetched. Press Download now to download it, or choose another voice.", { dl: true, cx: true }); }
    function removeStored(v) { killWork(); if (window.__shimClearDone) window.__shimClearDone(v.piperId); return opfs().then(function (d) { return Promise.all([id1(d, v.piperId + ".onnx"), id1(d, v.piperId + ".onnx.json")]); }).then(function () { state = "idle"; if (isPackaged(v.piperId)) { show("Removed the copy of " + v.name + " that an older version had stored; the voice is built into this extension.", { credit: v.credit }); } else { show(v.name + " removed from this extension's browser storage.", { dl: true, cx: true }); } P.removed = true; try { chrome.runtime.sendMessage({ ra: "piper-dl-ev", kind: "removed", piperId: v.piperId }); } catch (e2) {} /* tell every OTHER open voice list: runtime.sendMessage never reaches the sender's own frame */ try { window.dispatchEvent(new CustomEvent("ra-piper-removed", { detail: { piperId: v.piperId } })); } catch (e3) {} /* this page's own list */ }, function (e) { show("Could not remove the stored voice (" + (e && e.message || e) + ").", {}); }); }
    function id1(d, n) { return d.removeEntry(n).catch(function () {}); }
    var prog = false, lastPkg = false;
    function setSel(v) { prog = true; try { sel.value = v; sel.dispatchEvent(new Event("change")); } finally { prog = false; } }
    function revert() { if (lastSys != null) { if (sel.value !== lastSys) setSel(lastSys); return "restored"; } if (!sel.querySelector('option[value=""]')) { var ph = document.createElement("option"); ph.value = ""; ph.textContent = "Choose a voice"; sel.insertBefore(ph, sel.firstChild); } setSel(""); return "none"; }
    function after(r, mid) { return r === "restored" ? "Switched back to " + sysName() + "." + (mid ? "" : " Press Play to continue.") : "Pick a voice to continue."; }
    function sysName() { var o = sel.options[sel.selectedIndex]; return o ? o.textContent.replace(/ \([a-z]{2,3}(-[A-Za-z0-9-]+)?, (local|online)\)$/i, "") : "the system voice"; }
    function onChange() {
      if (!isPiper()) { if (!prog && sel.value !== "") lastSys = sel.value; state = "none"; box.hidden = true; if (!busy()) disposeAll(); return; }
      if (state === "loading" && loadName) return; /* a Piper download is running: keep its progress line, whatever is selected meanwhile */
      var v = piperVoice(); curName = v.name;
      if (loadedIds[v.piperId]) { state = "ready"; if (isPackaged(v.piperId)) { showCreditOnly(v); } else { show(v.name + " is loaded.", { rm: true }); } return; }
      state = "idle";
      if (isPackaged(v.piperId)) {
        /* Bundled build: nothing to set up or download, so no notice box - only the small voice-credit line. A leftover copy stored by an older version gets one removal note, without download wording. */
        showCreditOnly(v);
        Promise.all([storedSize(v.piperId), storedOk(v.piperId)]).then(function (z) { var n = z[0]; if (!n || state !== "idle" || !isPiper()) return; show("An older version also stored a copy of " + v.name + " in browser storage; it is no longer needed.", { rm: true, credit: v.credit }); if (!z[1]) P.wrongSize = mb(n); });
        return;
      }
      /* Say nothing until the storage check resolves. The previous interim note claimed the voice was
         "downloaded and kept" and offered "Download now" while the sha256 was still running (seconds on a
         120 MB file), and for a never-downloaded voice that false note stayed until the next Play attempt. */
      box.hidden = true;
      Promise.all([storedSize(v.piperId), storedOk(v.piperId)]).then(function (z) { var n = z[0]; if (state !== "idle" || !isPiper()) return; if (!n) { notStored(v); return; } if (z[1]) { show(v.name + " is stored in this extension's browser storage (" + mb(n) + " MB).", { dl: false, cx: true, rm: true }); P.storedMB = mb(n); } else { show(v.name + ": the stored copy (" + mb(n) + " MB) does not match the expected file (wrong size or checksum), so it will not be used. Nothing was fetched. Press Download now to replace it (about " + v.sizeMB + " MB), or remove it.", { dl: true, cx: true, rm: true }); P.wrongSize = mb(n); } });
    }
    var loadGen = 0;
    function startLoad(v) {
      loadGen++; P.verifying = false; allow[v.piperId] = 1; loadName = v.name; loadId = v.piperId; state = "loading"; show("Downloading " + v.name + "...", { bar: true, cx: true }); bar.removeAttribute("value");
      return wload(v.piperId).then(function () { loadName = ""; loadId = ""; loadedIds[v.piperId] = true; if (state === "loading") { var sv = piperVoice(); if (sv && sv.piperId !== v.piperId) { state = "idle"; onChange(); } else { state = "ready"; show(v.name + " is loaded.", { rm: true }); } } }, function (e) { if (e && e.message === "stale") return; fail("Could not download " + v.name + " (" + (e && e.message || e) + ")."); }).then(function () { delete allow[v.piperId]; });
    }
    function progress(p) { if (!box) init(); if (!box) return; lastPkg = !!p.pkg; if (state !== "loading") { state = "loading"; show((p.pkg ? "Loading " : "Downloading ") + (loadName || curName) + "...", { bar: true, cx: true }); }
      if (p.total && p.total >= 1000000) { bar.max = p.total; bar.value = p.loaded; txt.textContent = (p.pkg ? "Loading " : "Downloading ") + (loadName || curName) + "... " + mb(p.loaded) + " of " + mb(p.total) + " MB"; P.dl = { loaded: p.loaded, total: p.total }; } else { txt.textContent = (p.pkg ? "Loading " : "Downloading ") + (loadName || curName) + "... " + mb(p.loaded) + " MB"; } }
    /* The model file is fully downloaded and its checksum check (then the save) is running: say so, keep the bar full. */
    function phase(ph) { if (!box || state !== "loading" || ph !== "verify") return; if (bar && !bar.hidden) { if (bar.max) bar.value = bar.max; } txt.textContent = "Verifying " + (loadName || curName) + "\u2026 download complete, checking the file."; P.verifying = true; }
    function ready() { var ln = loadName, lid = loadId; loadName = ""; loadId = ""; if (box && state === "loading") { state = "ready"; var v = piperVoice(); if (lid) loadedIds[lid] = true; else if (v) loadedIds[v.piperId] = true; if (lid && v && v.piperId !== lid) { state = "idle"; onChange(); } else if (v && isPackaged(v.piperId)) { showCreditOnly(v); } else { show((ln || curName) + " is loaded.", { rm: true }); } } }
    function fail(m) { loadName = ""; loadId = ""; m = String(m).replace(/[.\s]+$/, ""); if (!box) init(); var mid = busy(); /* speaking when it failed: the fallback voice carries on by itself */ disposeAll(); state = "error"; var r = revert(); show(m + ". " + after(r, mid), {}); P.lastFail = m; }
    function cancel() { var lid = loadId; loadName = ""; loadId = ""; var was = state, pv = was === "loading" ? (lid ? { piperId: lid } : piperVoice()) : null; killWork(); state = "cancelled"; var r = revert(); show((was === "loading" ? (lastPkg ? "Loading cancelled. " : "Download cancelled. ") : "Piper not used. ") + after(r), {});
      /* Cancel discards the voice: also when the file had been fully downloaded and was only being verified or saved, the same as a Cancel from the voice list. The terminated worker can still finish its save a moment later (the two file writes are not atomic), so the pair is removed now and swept again, but only while no newer download of this voice has started. A packaged voice stores nothing. */
      if (pv && !lastPkg) { var myLoad = loadGen, pid = pv.piperId;
        var sweep = function () { if (loadGen !== myLoad) return; opfs().then(function (d) { return Promise.all([id1(d, pid + ".onnx"), id1(d, pid + ".onnx.json")]); }).then(function () {
          if (loadGen !== myLoad) return;
          if (window.__shimClearDone) window.__shimClearDone(pid);
          try { chrome.runtime.sendMessage({ ra: "piper-dl-ev", kind: "removed", piperId: pid }); } catch (e2) {} /* every OTHER open voice list */
          try { window.dispatchEvent(new CustomEvent("ra-piper-removed", { detail: { piperId: pid } })); } catch (e3) {} /* this page's own list */
        }, function () {}); };
        sweep(); setTimeout(sweep, 150); setTimeout(sweep, 1600); setTimeout(sweep, 9200); } }
    function killWork() { allow = {}; okIds = {}; residentGen++; residentOk = {}; if (window.__shimAbort) window.__shimAbort(); if (window.__shimClearCache) window.__shimClearCache(); killPool(); var w = wcb; wcb = {}; Object.keys(w).forEach(function (k) { w[k].rej(new Error("stale")); }); killPending(); loadedIds = {}; }
    function disposeAll() { killWork(); }
    function busy() { return !!cur || running || waiting.length; }
    document.addEventListener("DOMContentLoaded", init); setTimeout(init, 500); setTimeout(function () { init(); if (sel && isPiper()) onChange(); }, 1500);
    var wbox = null;
    function wait(on) { if (!box) init(); if (!box) return; if (!wbox) { wbox = document.createElement("div"); wbox.id = "piper-wait"; wbox.setAttribute("role", "status"); wbox.setAttribute("aria-live", "polite"); wbox.textContent = "Preparing audio\u2026"; wbox.hidden = true; document.body.appendChild(wbox); } wbox.hidden = !on; }
    /* A download started from the dropdown arrow (or another extension page) finished: if the note is
       offering that same voice for download, the offer is now stale - replace it with the stored note. */
    chrome.runtime.onMessage.addListener(function (msg) {
      if (!msg || msg.ra !== "piper-dl-ev" || msg.kind !== "done" || !box || state !== "idle") return;
      var v = piperVoice(); if (!v || v.piperId !== msg.piperId) return;
      storedOk(v.piperId).then(function (ok) {
        if (!ok || state !== "idle") return;
        var vv = piperVoice(); if (!vv || vv.piperId !== msg.piperId) return;
        storedSize(v.piperId).then(function (n) { if (state === "idle") { show(v.name + " is stored in this extension's browser storage (" + mb(n) + " MB).", { dl: false, cx: true, rm: true }); P.storedMB = mb(n); } });
      }, function () {});
    });
    return { wait: wait, stored: storedOk, notStored: notStored, progress: progress, phase: phase, ready: ready, fail: fail, cancel: cancel, init: init, disposeIfPiperUnused: function () { if (worker) disposeAll(); window.__shimClearDone(); }, setName: function (n) { curName = n; } };
  })();

  /* A pool of workers, only where it has been measured: Firefox, four cores or more.
     Firefox does not give an extension page SharedArrayBuffer, so the engine runs on one thread
     and a second worker is what removes the long wait before a long sentence while a short one
     plays. Chromium does give an extension page cross-origin isolation and SharedArrayBuffer
     (measured: crossOriginIsolated true, typeof SharedArrayBuffer "function" on the reader page),
     so the engine already uses several WASM threads there and a second worker would oversubscribe
     the cores; Chromium also has its own measured playback, Stop and reload results and stays at
     one worker. The condition tests SharedArrayBuffer rather than crossOriginIsolated because
     SharedArrayBuffer is what the engine's thread count actually gates on. Firefox is identified
     by its own API, runtime.getBrowserInfo, not by a user-agent string. */
  var POOL_MAX = 2, pool = [], poolRR = 0;
  function poolSize() {
    var hc = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 1;
    var single = typeof SharedArrayBuffer === "undefined";
    var firefox = typeof browser !== "undefined" && !!(browser && browser.runtime && typeof browser.runtime.getBrowserInfo === "function");
    return (single && firefox && hc >= 4) ? POOL_MAX : 1;
  }
  var msgAt = {};
  var handleWMsg = function (e) { var m = e.data; if (m && m.id) msgAt[m.id] = Date.now(); lastMsg = Date.now(); if (m.ready) return; if (m.prog) { UI.progress(m.prog); return; } if (m.phase) { UI.phase(m.phase); return; } var cb = wcb[m.id]; delete wcb[m.id]; if (!cb) return; if (m.error) cb.rej(new Error(m.error)); else if (m.loaded) { P.loadInfo = { ms: m.ms, res: m.res }; cb.res(true); } else { P.pf.workerMs = m.ms; cb.res(new Blob([m.ab], { type: "audio/wav" })); } };
  /* A worker that dies takes only its own jobs with it, and leaves the pool: the other worker keeps
     producing, and the next job builds a fresh worker instead of posting into a dead one. */
  var handleWErr = function (e, w) {
    P.workerError = String(e.message || e);
    console.log('WERR ' + e.message + ' | ' + e.filename + ':' + e.lineno + ':' + e.colno);
    var ids = (w && w.__jobs) ? w.__jobs.slice() : Object.keys(wcb);
    ids.forEach(function (k) { var cb = wcb[k]; delete wcb[k]; delete msgAt[k]; if (cb) cb.rej(new Error("worker error: " + (e.message || "unknown"))); });
    if (w) { try { w.terminate(); } catch (x) {} var i = pool.indexOf(w); if (i >= 0) pool.splice(i, 1); if (worker === w) worker = null; if (w.__jobs) w.__jobs.length = 0; w.__loading = 0; }
    UI.fail("The Piper worker stopped (" + (e.message || "unknown error") + ").");
  };
  function makeWorker() {
    P.workerError = null;
    var w = new Worker(ROOT + "worker.js");
    w.__jobs = [];
    w.onmessage = handleWMsg;
    w.onerror = function (e) { handleWErr(e, w); };
    return w;
  }
  /* worker.js has no queue of its own, so a second job posted to a worker that is still synthesising
     waits behind the first. Hand the job to an idle worker when there is one, and only fall back to
     round robin when every worker is busy. */
  function getWorker(forLoad, playing) {
    /* An idle worker first. Then, for a synthesis job, a worker whose only outstanding work is a load:
       posting the job behind that load on the same worker costs nothing and the sentence runs the moment
       the model is there, where a fresh worker would have to load its own copy first. */
    var idle = null, loadingOnly = null;
    for (var i = 0; i < pool.length; i++) {
      var w = pool[i], jobs = (w.__jobs && w.__jobs.length) || 0;
      if (!jobs) { idle = w; break; }
      if (!forLoad && !loadingOnly && jobs === (w.__loading || 0)) loadingOnly = w;
    }
    if (idle) { worker = idle; return idle; }
    if (loadingOnly) { worker = loadingOnly; return loadingOnly; }
    /* The second worker is built only once a sentence is already playing. Building it earlier - during the
       first sentence's synthesis, or for the look-ahead that precedes it - puts a second copy of the model
       load on the same cores as that first sentence, and the measurement is 553 ms of first audio for it.
       Until then a job waits on the worker that is already there, which worker.js runs in order. */
    if (pool.length < poolSize() && (pool.length === 0 || playing)) { var w2 = makeWorker(); pool.push(w2); worker = w2; return w2; }
    var next = pool[poolRR++ % pool.length];
    worker = next; return next;
  }
  function killPool() {
    for (var i = 0; i < pool.length; i++) { try { pool[i].terminate(); } catch (e) {} }
    pool = []; poolRR = 0; worker = null;
  }
  function wpredict(id, text, loadOnly) {
    var __w = getWorker(!!loadOnly, !!(cur && cur.src));
    return new Promise(function (res, rej) {
      var k = ++wid; lastMsg = Date.now(); msgAt[k] = Date.now();
      if (__w.__jobs) __w.__jobs.push(k);
      if (loadOnly) __w.__loading = (__w.__loading || 0) + 1;
      var settle = function (fn) { return function (v) { if (__w.__jobs) { var j = __w.__jobs.indexOf(k); if (j >= 0) __w.__jobs.splice(j, 1); } if (loadOnly) __w.__loading = Math.max(0, (__w.__loading || 0) - 1); delete msgAt[k]; return fn(v); }; };
      wcb[k] = { res: settle(res), rej: settle(rej) };
      var lim = (loadOnly ? 30000 : 30000 + 120 * String(text || "").length);
      /* The watchdog is per job: only this job's own worker traffic refreshes it, so one silent
         worker still trips its timeout while the other worker keeps talking. */
      var t = setInterval(function () {
        if (!wcb[k]) { clearInterval(t); return; }
        if (Date.now() - (msgAt[k] || 0) > lim) {
          clearInterval(t); var c = wcb[k]; delete wcb[k]; delete msgAt[k];
          if (__w.__jobs) { var j = __w.__jobs.indexOf(k); if (j >= 0) __w.__jobs.splice(j, 1); }
          if (loadOnly) __w.__loading = Math.max(0, (__w.__loading || 0) - 1);
          /* A worker that has gone silent is taken out of the pool while another one is alive: it will not
             answer again, and leaving it in place would let the next job land on it. */
          if (!loadOnly && pool.length > 1) { try { __w.terminate(); } catch (x) {} var pj = pool.indexOf(__w); if (pj >= 0) pool.splice(pj, 1); if (worker === __w) worker = null; if (__w.__jobs) __w.__jobs.length = 0; __w.__loading = 0; }
          c.rej(new Error(loadOnly ? "the download stopped, no data received" : "the voice engine stopped responding"));
        }
      }, 250);
      __w.postMessage({ id: k, voiceId: id, text: text, type: loadOnly ? "load" : "predict", dl: !!(loadOnly && allow[id]) }); /* network fetch only when the user pressed Download */
    }).then(function (r) { if (loadOnly) return r; UI.ready(); return r; });
  }
  function wload(id) { return wpredict(id, "", true); }
  /* Latest-wins scheduler: at most one running synthesis plus the jobs still wanted (speak + one prefetch). Cancel drops every waiting job at once. */
  var waiting = [], running = 0, epoch = 0, runJob = null, lastVoice = null, inflight = [];
  function pump() {
    if (running >= poolSize() || !waiting.length) return;
    var idx = waiting.findIndex(function (j) { return !j.prefetch; }); if (idx < 0) idx = 0;
    var job = waiting.splice(idx, 1)[0]; running++; runJob = job; inflight.push(job); var myEpoch = epoch; P.pf.ran = (P.pf.ran || 0) + 1;
    gateId(job.id).then(function () { if (myEpoch !== epoch) throw new Error("stale"); return wpredict(job.id, job.text); }).then(function (r) { okIds[job.id] = 1; return r; }).then(function (r) { if (myEpoch !== epoch) throw new Error("stale"); doneAdd(job.key, r, job.parentKey); return r; }).then(function (r) { (job.extra || []).forEach(function (x) { x.res(r); }); return job.res(r); }, function (e) { if (!(e && e.message === "stale")) delete okIds[job.id]; (job.extra || []).forEach(function (x) { x.rej(e); }); job.rej(e); }).then(function () { var i = inflight.indexOf(job); if (i >= 0) inflight.splice(i, 1); if (myEpoch === epoch) { running = Math.max(0, running - 1); runJob = null; pump(); } }, function () { var i = inflight.indexOf(job); if (i >= 0) inflight.splice(i, 1); if (myEpoch === epoch) { running = Math.max(0, running - 1); runJob = null; pump(); } });
  }
  function run(id, text, isPrefetch, holder) {
    return new Promise(function (res, rej) {
      var job = { id: id, text: itemText(text), key: itemKey(id, text), parentKey: text && typeof text === "object" ? JSON.stringify(["parent", id, text.parent]) : itemKey(id, text), prefetch: !!isPrefetch, res: res, rej: rej }; if (holder) holder.job = job;
      waiting.push(job);
      P.pf.maxWaiting = Math.max(P.pf.maxWaiting || 0, waiting.length); pump();
    });
  }
  /* Prototype (lean57): true abort. A synthesis already running in the worker cannot be interrupted, so cancel terminates the worker; the next job starts a new one and reloads the stored model. */
  window.__shimAbort = function () { epoch++; running = 0; runJob = null; inflight.length = 0; };
  function abortRunning() { if (!running) return; epoch++; running = 0; runJob = null; inflight.length = 0; killPool(); var w = wcb; wcb = {}; Object.keys(w).forEach(function (k) { w[k].rej(new Error("stale")); }); sessions = {}; P.pf.aborted = (P.pf.aborted || 0) + 1; ev("abort-running"); }
  function killPending() { var w = waiting; waiting = []; w.forEach(function (j) { j.rej(new Error("stale")); }); P.pf.skipped = (P.pf.skipped || 0) + w.length; }
  /* A release has to be a clean stop, not a silent one: the same teardown cancel performs, so a
     sentence paused at the moment of release leaves no live source, no half-open buffer source and
     no stale paused flag behind, and the next Play builds a fresh worker and a fresh context. */
  var piperDispose = function () { if (paused && cur && cur.u) releasedPaused = cur.u; done.clear(); doneBytes = 0; gen++; if (cur && cur.src) { try { cur.src.onended = null; cur.src.stop(); } catch (e) {} } cur = null; paused = false; killPool(); sessions = {}; cache = []; killPending(); if (ctx) { quiet(ctx.close()); ctx = null; } };
  /* The look-ahead for sentence N+1 is registered only after speak(N) has taken its own audio (cache hit or its job queued). Registered earlier it replaced the one cache slot, so the audio just prefetched for N was thrown away and every sentence was synthesized twice. */
  var awaitingGet = false, pendingPf = null;
  function flushPf() { awaitingGet = false; var p = pendingPf; pendingPf = null; if (p) doPrefetchList(p.texts, p.voice); }
  function prefetchAhead(texts, voice) { var t = expandTexts((texts || []).slice(0, LOOKAHEAD)); if (cur && cur.parts && cur.parts.length > 1) t = cur.parts.slice(cur.idx + 1).concat(t); if (awaitingGet) { pendingPf = { texts: t, voice: voice }; return; } doPrefetchList(t, voice); }
  function prefetch(text, voice) { prefetchAhead([text], voice); }
  /* Reconcile the cache to the wanted window: keep entries that are still wanted (one per occurrence), start missing ones in order, drop the rest (a waiting job of a dropped entry is removed from the queue; a running or finished one is just not kept). */
  function doPrefetchList(texts, voice) {
    if (!voice || !voice.piperId) return; var pool = cache.slice(), next = [];
    texts.forEach(function (text) {
      var key = itemKey(voice.piperId, text), i = -1; for (var k = 0; k < pool.length; k++) if (pool[k].key === key) { i = k; break; }
      if (i >= 0) { next.push(pool.splice(i, 1)[0]); return; }
      var de = doneGet(key); if (de) { P.pf.storeHits = (P.pf.storeHits || 0) + 1; next.push({ key: key, job: {}, p: Promise.resolve(de.blob) }); return; }
      P.pf.started++; var holder = {}, mine = { key: key, job: holder, p: null }; mine.p = run(voice.piperId, text, true, holder); next.push(mine);
      mine.p.then(function () {}, function () {});
    });
    pool.forEach(function (e) { var j = e.job.job, w = j ? waiting.indexOf(j) : -1; if (w >= 0) { waiting.splice(w, 1); j.rej(new Error("stale")); P.pf.dropped = (P.pf.dropped || 0) + 1; } P.pf.discarded++; });
    cache = next; P.pf.maxCache = Math.max(P.pf.maxCache, cache.length);
  }
  /* Never download implicitly: speaking needs the model already stored with the expected sizes, unless the user's Download now is running. A packaged voice (listed in packaged.js) needs no storage check - the worker reads it from the extension package. */
  function gateId(id) { if (allow[id] || okIds[id] || isPackaged(id)) return Promise.resolve(); return UI.stored(id).then(function (ok) { if (!ok) { var v = PV.filter(function (x) { return x.piperId === id; })[0]; if (v) UI.notStored(v); throw new Error("notstored"); } }); }
  function gate(v) { return gateId(v.piperId); }
  /* Navigation (Next/Prev) cancel: keep finished or still-wanted look-ahead entries whose text is in the new window (one per occurrence); drop the rest. The worker is kept only when its running job is a kept entry whose result is wanted; if the target (first window text) is neither cached nor running, or the running job is not kept, the worker is terminated as before. Stop/Play/voice changes never pass a window and clear everything. */
  function keepWindow(texts) {
    texts = expandTexts(texts);
    var id = lastVoice.piperId, pool = cache.slice(), kept = [];
    texts.forEach(function (t) { if (!t) return; var key = itemKey(id, t); for (var k = 0; k < pool.length; k++) if (pool[k].key === key) { kept.push(pool.splice(k, 1)[0]); return; } });
    var targetKey = texts[0] ? itemKey(id, texts[0]) : null, targetDone = targetKey !== null && !!doneGet(targetKey) /* touch: the target stays most recent in the store */, targetIn = kept.some(function (e) { return e.key === targetKey; }) || targetDone;
    /* A running job is wanted when it belongs to a kept entry, or its own text (same voice) is in the window (a direct speak job has no cache entry). */
    var runKept = running && runJob && (kept.some(function (e) { return e.job && e.job.job === runJob; }) || (runJob.id === id && texts.some(function(t) { return itemKey(id,t) === runJob.key; })));
    var keepers = kept.map(function (e) { return e.job && e.job.job; });
    pool.forEach(function (e) { var j = e.job && e.job.job, w = j ? waiting.indexOf(j) : -1; if (w >= 0) { waiting.splice(w, 1); j.rej(new Error("stale")); P.pf.dropped = (P.pf.dropped || 0) + 1; } });
    var rest = waiting.filter(function (j) { return keepers.indexOf(j) < 0; }); rest.forEach(function (j) { waiting.splice(waiting.indexOf(j), 1); j.rej(new Error("stale")); P.pf.skipped = (P.pf.skipped || 0) + 1; });
    if (running && (!runKept || !targetIn && !(runJob && texts[0] && runJob.key === itemKey(id,texts[0])))) {
      /* Two jobs can be in flight now, so the keep decision drops every one of them, not just the last
         started one: a kept entry for a job that was aborted would be a sentence the reader has left. */
      var live = inflight.slice(); if (runJob && live.indexOf(runJob) < 0) live.push(runJob);
      abortRunning(); kept = kept.filter(function (e) { return !(e.job && live.indexOf(e.job.job) >= 0); });
    }
    cache = kept; P.pf.keptOnNav = (P.pf.keptOnNav || 0) + kept.length;
    if (targetDone && !running && waiting.length) pump(); /* target is served from the store: kept waiting jobs need not wait for a later request */
  }
  var synth = {
    getVoices: function () { return native.getVoices().concat(PV); },
    speak: function (u) {
      if (!u.voice || !u.voice.piperId) { waitStop(); UI.disposeIfPiperUnused(); return native.speak(toNative(u)); } UI.setName(u.voice.name);
      lastVoice = u.voice; awaitingGet = true; pendingPf = null; var my = ++gen; var parts = expandTexts([u.text]); cur = { u: u, my: my, src: null, parts: parts, idx: 0, resumeChunk: null }; waitStart(my); var t0 = performance.now(); ev("speak", u.text.slice(0, 30) + "|r=" + u.rate);
      var terminal = false, started = false, staleCounted = false, expectedIdx = 0, retried = false;
      function markStale() { if (!staleCounted) { staleCounted = true; P.lifecycle.staleChunkDropped++; } }
      function live() { if (my !== gen || terminal || !cur || cur.my !== my) { markStale(); return false; } return true; }
      function seg(i) {
        hasPlayed = true;
        if (!live()) return Promise.resolve();
        if (paused) { P.lifecycle.pausedPlayBlocked++; cur.resumeChunk = function () { seg(i).catch(fail); }; return Promise.resolve(); }
        if (i !== expectedIdx) { P.lifecycle.unexpectedChunkIdx++; return Promise.resolve(); }
        var pt = parts[i], last = i === parts.length - 1; cur.idx = i;
        return gate(u.voice).then(function () { if (!live()) throw new Error("stale"); var p = getWav(u.voice.piperId, pt); if (i === 0) flushPf(); return p; }).then(function (wav) {
          if (!live()) return;
          return Promise.resolve().then(function () { return getBuf(itemKey(u.voice.piperId, pt), wav); }).then(function (buf) {
            if (!live()) return;
            function play() {
            if (!live()) return;
            if (paused) { P.lifecycle.pausedPlayBlocked++; waitStop(); cur.resumeChunk = play; return; }
            var src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = u.rate || 1; src.connect(ctx.destination); cur.src = src;
            P.lastDur = buf.duration; var ended = false; src.onended = function () {
              if (ended) { P.lifecycle.duplicateLifecycleEvent++; return; } ended = true;
              if (!live()) return; cur.src = null;
              function advance() { if (!live()) return; expectedIdx = i + 1; if (!last) { waitStart(my); seg(i + 1).catch(fail); return; } terminal = true; P.lifecycle.ends++; ev("end"); cur = null; if (u.onend) u.onend({}); }
              if (paused) { P.lifecycle.pausedPlayBlocked++; cur.resumeChunk = advance; return; } advance();
            };
            var go = ctx.state === "suspended" && !paused ? quiet(ctx.resume()) : Promise.resolve(); P.ctxAtStart = ctx.state; if (paused) { quiet(ctx.suspend()); } src.start(); waitStop(); ev("start", { dur: buf.duration, part: i }); if (i === 0) { if (started) { P.lifecycle.duplicateLifecycleEvent++; } else { started = true; P.lifecycle.starts++; if (u.onstart) u.onstart({}); } }
            }
            play();
          });
        });
      }
      function fail(e) { if (e && e.message === "stale") { markStale(); return; } if (my !== gen || terminal) { markStale(); return; }
        /* The engine itself failed - a worker went silent or died - and another worker is alive: ask for the
           same sentence once more instead of ending the reading and tearing the pool down. */
        if (!retried && cur && /stopped responding|worker error/.test(String(e && e.message || e)) && pool.length > 0) {
          retried = true; P.lifecycle.retries = (P.lifecycle.retries || 0) + 1; ev("retry", String(e && e.message || e).slice(0, 40));
          var ridx = cur.idx; if (cur.src) { try { cur.src.onended = null; cur.src.stop(); } catch (x) {} cur.src = null; }
          seg(ridx).catch(fail); return;
        }
        terminal = true; P.lifecycle.errors++; if (my === gen) { awaitingGet = false; pendingPf = null; waitStop(); } if (e && e.message === "notstored") { if (u.onerror) u.onerror({ error: "piper-failed", notstored: true, message: "the voice is not stored yet" }); return; } if (e && e.message === "stale") return; var msg = String(e && e.message || e).slice(0, 120); UI.fail("Piper stopped: " + msg.slice(0, 80) + "."); ev("error", msg); if (u.onerror) u.onerror({ error: "piper-failed", message: msg }); }
      seg(0).catch(fail);
    },
    prefetch: prefetch, prefetchAhead: prefetchAhead, lookahead: LOOKAHEAD,
    __dbg: { cacheKeys: function () { return cache.map(function (e) { return e.key; }); }, waiting: function () { return waiting.map(function (j) { return { text: j.text, prefetch: j.prefetch }; }); }, running: function () { return running; }, done: function () { return { parents: Array.from(new Set(Array.from(done.keys()).map(parentKey))).length, keys: Array.from(done.keys()), bytes: doneBytes, maxEntries: DONE_MAX, maxBytes: DONE_BYTES }; }, P: P },
    /* A packaged voice (bundled build) counts as stored: the first-use recommendation auto-selects it instead of offering a download that no longer exists. */ piperStored: function (v) { return v && v.piperId ? (isPackaged(v.piperId) ? Promise.resolve(true) : UI.stored(v.piperId)) : Promise.resolve(false); },
    cancel: function (opt) { waitStop(); native.cancel(); awaitingGet = false; pendingPf = null; if (opt && opt.keep && lastVoice && lastVoice.piperId) keepWindow(opt.keep); else { cache = []; var live = running > 0 || inflight.length > 0; killPending(); abortRunning(); if (live) killPool(); } gen++; if (cur && cur.src) { try { cur.src.onended = null; cur.src.stop(); } catch (e) {} } cur = null; paused = false; if (ctx && ctx.state === "suspended") quiet(ctx.resume()); ev("cancel"); },
    /* Live rate for the current Piper sentence: only the playback speed of the source changes (the audio and the cache are rate-independent). Returns false when there is no current Piper utterance or playback is paused, so the engine falls back to its existing restart. */
    setLiveRate: function (rate) { if (!cur || paused || !cur.u || !cur.u.voice || !cur.u.voice.piperId) return false; var r = Number(rate); if (!(r > 0)) return false; cur.u.rate = r; if (cur.src) { try { cur.src.playbackRate.value = r; } catch (e) { return false; } } P.pf.liveRate = (P.pf.liveRate || 0) + 1; return true; },
    pause: function () { native.pause(); if (cur) { paused = true; if (ctx) quiet(ctx.suspend()); ev("pause"); } },
    /* Resume after the session was released while paused: there is no live context or source left to
       resume, so the sentence starts again from its beginning on a fresh worker instead of doing nothing. */
    resume: function () { native.resume(); if (paused) { paused = false; if (ctx) quiet(ctx.resume()); var nextChunk = cur && cur.resumeChunk; if (nextChunk) { cur.resumeChunk = null; nextChunk(); } ev("resume"); return; } if (releasedPaused) { var u = releasedPaused; releasedPaused = null; ev("resume-restart"); try { this.speak(u); } catch (e) {} } },
    get speaking() { return !!cur || native.speaking; }, get pending() { return native.pending; }, get paused() { return paused || native.paused; },
    addEventListener: function () { return native.addEventListener.apply(native, arguments); }, removeEventListener: function () { return native.removeEventListener.apply(native, arguments); }
  };
  Object.defineProperty(synth, "onvoiceschanged", { get: function () { return native.onvoiceschanged; }, set: function (f) { native.onvoiceschanged = f; } });
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = Utter;
})();
