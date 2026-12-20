/* shared/piper-download.js — per-voice download driver shared by popup and reader.
 * The only network path: a Piper worker spawned with dl:true (the user clicked a download arrow).
 * The worker verifies size+sha256 of both voice files and writes browser storage (OPFS) only after
 * both verify, so cancel / offline / corruption never leave a partial copy.
 * Depends on shared/piper-pins.js (PIPER_PINS). */
"use strict";
window.RAPiperDL = (function () {
  function pins(piperId) { return window.PIPER_PINS[piperId]; }
  /* The worker stores voice files under the OPFS "piper" subdirectory (see piper/worker.js opfsDir). */
  function opfs() { return navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle("piper"); }); }
  /* Existence + exact pinned sizes only: cheap enough to run for every listed voice on every
     listbox open. Integrity (sha256) is verified by the worker before anything is stored, and
     again by the reader's selection note (piper/shim.js), so the arrow decision does not re-hash:
     hashing each downloaded voice on open loads every model into the page's memory at once. */
  function storedSizeOk(piperId) {
    var p = pins(piperId);
    return opfs().then(function (dir) {
      return Promise.all([[p.size, ".onnx"], [p.jsonSize, ".onnx.json"]].map(function (x) {
        return dir.getFileHandle(piperId + x[1]).then(function (fh) { return fh.getFile(); }).then(function (f) { return f.size === x[0]; }, function () { return false; });
      })).then(function (r) { return r[0] && r[1]; });
    });
  }
  function storedOk(piperId) {
    var p = pins(piperId);
    return opfs().then(function (dir) {
      return Promise.all([[p.size, p.sha, ".onnx"], [p.jsonSize, p.jsonSha, ".onnx.json"]].map(function (x) {
        return dir.getFileHandle(piperId + x[2]).then(function (fh) { return fh.getFile(); }).then(function (f) {
          if (f.size !== x[0]) return false;
          return f.arrayBuffer().then(function (ab) {
            return crypto.subtle.digest("SHA-256", ab).then(function (d) {
              var h = Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
              return h === x[1];
            });
          });
        }, function () { return false; });
      })).then(function (r) { return r[0] && r[1]; });
    });
  }
  function remove(piperId) {
    return opfs().then(function (dir) {
      return Promise.all([dir.removeEntry(piperId + ".onnx").catch(function () {}), dir.removeEntry(piperId + ".onnx.json").catch(function () {})]);
    });
  }
  /* download(piperId, onProgress) -> Promise. onProgress(loaded, total) is monotonic: the worker reports a combined fraction across both files of the voice, so the small .onnx.json finishing first never shows 100% early.
     Rejects with Error(message) on failure; nothing is stored in that case. */
  var startGen = {};
  /* A download that stops receiving bytes must not leave the user with a frozen ring and Cancel as the
     only way out. Every worker message (ready, prog, phase) re-arms a timer; if nothing arrives in the
     window for the current phase the download is treated as stalled: the worker is terminated, the voice's
     partial pair is swept with the same remove() Cancel uses, and the promise rejects with a message the
     voice list can show.
     There are three windows because the three phases are not the same thing:
       CONNECT_MS - from starting a request to its first byte. DNS, TLS, a redirect and a slow server's
                    think time all happen here and none of them is a stalled transfer, so it gets the same
                    long window as verification.
       STALL_MS   - bytes are moving and then stop. This is the only window that means "the connection
                    stalled", and every progress report re-arms it, so a slow transfer that keeps moving
                    is safe.
       VERIFY_MS  - the file has arrived and its checksum is being computed, with no network traffic at all.
     The rejection names the phase it was actually in, so a slow first byte or a long checksum is never
     reported as a stalled connection. */
  var CONNECT_MS = 120000, STALL_MS = 30000, VERIFY_MS = 120000;
  var WINDOW_MS = { connect: CONNECT_MS, download: STALL_MS, verify: VERIFY_MS };
  var STALL_TEXT = {
    connect: function (s) { return "the connection did not answer for " + s + " seconds"; },
    download: function (s) { return "the connection stalled: no data for " + s + " seconds"; },
    verify: function (s) { return "checking the downloaded file did not finish within " + s + " seconds"; }
  };
  function download(piperId, onProgress, onPhase) {
    var myGen = startGen[piperId] = (startGen[piperId] || 0) + 1;
    var worker = new Worker("../piper/worker.js");
    var settled = false, stallT = 0;
    var done = new Promise(function (res, rej) {
      function arm(ph) {
        if (settled) return;
        var ms = WINDOW_MS[ph] || STALL_MS;
        clearTimeout(stallT);
        stallT = setTimeout(function () {
          if (settled) return;
          settled = true;
          try { worker.terminate(); } catch (e) {}
          /* Same sweep as Cancel, and for the same reason: a terminated worker's last OPFS write can land
             after the terminate. Only while no newer download of this voice has started since. */
          var gen = myGen;
          var sweep = function () { if ((startGen[piperId] || 0) !== gen) return; remove(piperId).catch(function () {}); };
          setTimeout(sweep, 150); setTimeout(sweep, 1600); setTimeout(sweep, 9200);
          rej(new Error((STALL_TEXT[ph] || STALL_TEXT.download)(Math.round(ms / 1000))));
        }, ms);
      }
      arm("connect"); /* a connection has to be made before any byte can arrive */
      worker.onmessage = function (e) {
        var m = e.data;
        if (settled) return;
        if (m.ready) { arm("connect"); worker.postMessage({ id: 1, voiceId: piperId, type: "load", dl: true }); return; }
        if (m.prog) { arm("download"); if (onProgress) onProgress(m.prog.loaded, m.prog.total); return; }
        if (m.phase) { arm(m.phase === "verify" ? "verify" : "connect"); if (onPhase) onPhase(m.phase); return; }
        settled = true; clearTimeout(stallT);
        if (m.error) rej(new Error(m.error)); else res(true);
      };
      worker.onerror = function (e) { if (settled) return; settled = true; clearTimeout(stallT); rej(new Error(e.message || "worker error")); };
    });
    /* cancel(): terminate the worker, then remove the voice's pair. Termination is immediate and can land
       MID-PERSIST: the worker writes only after both files verify, but the two writes are not atomic, so a
       killed worker can leave a partial pair behind (seen: a 0-byte .onnx.json after a cancel in the verify
       window). The delayed remove also covers a terminate processed after one or both writes finished; if the
       pair turned out complete it is removed too, which matches the cancel the user asked for. */
    return { promise: done.then(function (r) { worker.terminate(); return r; }, function (e) { worker.terminate(); throw e; }),
             cancel: function () {
               settled = true; clearTimeout(stallT);
               worker.terminate();
               /* The terminated worker's last OPFS write can still land well after the 150 ms remove on a large
                  voice (seen: a 0-byte .onnx.json 11 s after a cancel at 100% of Lessac). Sweep again later, but
                  ONLY while no newer download of this voice has started since this cancel: a cancel followed by an
                  immediate retry must never lose the retry's files to an old timer. */
               var gen = myGen;
               var sweep = function () { if ((startGen[piperId] || 0) !== gen) return; remove(piperId).catch(function () {}); };
               setTimeout(sweep, 150); setTimeout(sweep, 1600); setTimeout(sweep, 9200);
             } };
  }
  return { storedOk: storedOk, storedSizeOk: storedSizeOk, remove: remove, download: download, pins: pins };
})();
