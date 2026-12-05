/* shared/dl-agent.js — background download agent for Piper voices. Runs in an offscreen document
 * (Chromium) or an iframe inside the background event page (Firefox), so a download keeps running
 * when the toolbar popup or reader tab closes. Pages send {ra:"piper-dl", cmd} and get progress as
 * {ra:"piper-dl-ev"} broadcasts; on reopen they ask for "state" and resume the ring from real state.
 * Only extension pages may drive it (sender.id is this extension, never a tab/content script). */
(function () {
  "use strict";
  var dls = {}; /* piperId -> { job, loaded, total } */
  function ev(kind, id, extra) {
    var m = { ra: "piper-dl-ev", kind: kind, piperId: id };
    if (extra) for (var k in extra) m[k] = extra[k];
    try { var p = chrome.runtime.sendMessage(m); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }
  window.__raDlActive = function () { return Object.keys(dls).length > 0; }; /* the host's idle-close checks this */
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || msg.ra !== "piper-dl" || !sender || sender.id !== chrome.runtime.id) return;
    if (String(sender.url || "").indexOf(chrome.runtime.getURL("")) !== 0) return; /* extension pages only, never content scripts */
    if (msg.cmd === "state") {
      var s = {};
      Object.keys(dls).forEach(function (id) { s[id] = { loaded: dls[id].loaded, total: dls[id].total, phase: dls[id].phase || null }; });
      sendResponse({ downloads: s });
      return;
    }
    if (msg.cmd === "start") {
      var id = String(msg.piperId || "");
      if (!window.PIPER_PINS || !PIPER_PINS[id]) { sendResponse({ ok: false, error: "unknown voice" }); return; }
      if (dls[id]) { sendResponse({ ok: true, already: true, loaded: dls[id].loaded, total: dls[id].total, phase: dls[id].phase || null }); return; }
      var rec = { loaded: 0, total: 0, phase: null };
      dls[id] = rec;
      var job = window.RAPiperDL.download(id, function (l, t) { if (dls[id] !== rec) return; rec.loaded = l; rec.total = t; ev("prog", id, { loaded: l, total: t }); },
        function (ph) { if (dls[id] !== rec) return; rec.phase = ph; ev("phase", id, { phase: ph }); });
      rec.job = job;
      /* Only the download that still owns the slot may report: a Cancel that lands just as the worker
         finishes, or a new download of the same voice started after a Cancel, must never be overwritten
         by the old job's late "done". */
      job.promise.then(function () { if (dls[id] !== rec) return; delete dls[id]; ev("done", id); },
        function (e) { if (dls[id] === rec) { delete dls[id]; ev("error", id, { message: String(e && e.message || e) }); } });
      sendResponse({ ok: true });
      return;
    }
    if (msg.cmd === "cancel") {
      var cid = msg.piperId, r = dls[cid];
      if (r) {
        delete dls[cid]; if (r.job) r.job.cancel();
        /* Cancel discards the voice everywhere, also when the file was already complete and only being verified or saved:
           the cancel sweeps in piper-download.js remove the files, and every open voice list is told after each sweep
           (and only while no newer download of this voice has started) so none keeps a "downloaded" state. */
        [350, 1800, 9500].forEach(function (ms) { setTimeout(function () { if (!dls[cid]) ev("removed", cid); }, ms); });
      }
      ev("error", cid, { message: "cancelled" }); /* also when the start had not reached this agent yet: the list resets its ring */
      sendResponse({ ok: true });
      return;
    }
  });
  /* Firefox may suspend an idle event page, killing this iframe mid-download; light traffic while a
     download runs is the same keepalive the speech host uses. Chromium treats it as a no-op ping. */
  setInterval(function () {
    if (!Object.keys(dls).length) return;
    try { var k = chrome.runtime.sendMessage({ ra: "piper-dl-keepalive" }); if (k && k.catch) k.catch(function () {}); } catch (e) {}
  }, 20000);
})();
