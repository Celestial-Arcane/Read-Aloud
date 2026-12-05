/* Offscreen host for Piper right-click reading. Accepts only messages the background forwards (never page or content-script messages),
 * revalidates each one with RAPiperBridge, and sends events back to the background, which routes them to the owning tab and frame. */
(function () {
  "use strict";
  var synth = window.speechSynthesis, B = window.RAPiperBridge;
  function find(voiceId) { var id = String(voiceId).replace(/^piper:/, ""); return synth.getVoices().filter(function (v) { return v.piperId === id; })[0] || null; }
  // Keepalive: a long cold synthesis emits no messages, and an idle background event page can be suspended mid-read (the open port does not prevent it). A light runtime message every 20 s while a speak is in flight is the same kind of traffic that keeps ordinary reads alive.
  var kaTimer = null;
  // While a speak is in flight, also tell the OWNING PAGE the host is alive: the page-side start
  // watchdog (read-page.js) resets on this "working" event, so a cold synthesis of any length
  // survives and the watchdog only trips when the host is truly silent for 60s. Reuses the
  // existing piper-host-ev route: no new message type, and the router forwards unknown event
  // kinds to the owner unchanged.
  function kaTick() {
    try { var p = chrome.runtime.sendMessage({ ra: "piper-host-keepalive" }); if (p && p.catch) p.catch(function () {}); } catch (e) {} // background liveness (Firefox event page)
    try { var cur = host._current && host._current(); if (cur && cur.sid && cur.seq >= 0) { var q = chrome.runtime.sendMessage({ ra: "piper-host-ev", tabId: cur.tabId, frameId: cur.frameId, documentId: cur.documentId || null, event: { ra: "piper-ev", sid: cur.sid, seq: cur.seq, ev: "working" } }); if (q && q.catch) q.catch(function () {}); } } catch (e) {}
  }
  function kaStart() { kaStop(); kaTimer = setInterval(kaTick, 20000); }
  function kaStop() { if (kaTimer) { clearInterval(kaTimer); kaTimer = null; } }
  function kaWrap(u) { var oe = u.onerror, od = u.onend; u.onerror = function (e) { kaStop(); if (oe) oe(e); }; u.onend = function (e) { kaStop(); if (od) od(e); }; }
  // On Chromium the host is created with the WORKERS reason (no browser lifetime limit), so it closes itself when idle: 60 s after the last speak ends, with no in-flight speak and no live session, it asks the background to close the document (the background only closes when no session survives in session storage).
  var inFlight = 0, speaksStarted = 0, idleTimer = null;
  function armIdle() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } idleTimer = setTimeout(function () { idleTimer = null; if (inFlight || Object.keys(host._sessions || {}).length || (window.__raDlActive && window.__raDlActive())) return; try { var p = chrome.runtime.sendMessage({ ra: "piper-host-idle", speaks: speaksStarted }); if (p && p.catch) p.catch(function () {}); } catch (e) {} }, 60000); }
  function trackSpeak(u) { inFlight++; speaksStarted++; if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } var oe = u.onerror, od = u.onend; function done() { if (inFlight > 0) inFlight--; armIdle(); } u.onerror = function (e) { done(); if (oe) oe(e); }; u.onend = function (e) { done(); if (od) od(e); }; }
  var host = B.createHost({
    createUtterance: function (text, voiceId, rate, pitch) {
      var u = new window.SpeechSynthesisUtterance(text), v = find(voiceId);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = rate; u.pitch = pitch; return u;
    },
    synth: {
      speak: function (u) { trackSpeak(u); kaWrap(u); kaStart(); synth.speak(u); }, cancel: function (o) { kaStop(); inFlight = 0; armIdle(); if (o) synth.cancel(o); else synth.cancel(); }, pause: function () { synth.pause(); }, resume: function () { synth.resume(); },
      prefetch: function (text, voiceId) { var v = find(voiceId); if (v) synth.prefetch(text, v); },
      prefetchAhead: function (texts, voiceId) { var v = find(voiceId); if (v) { if (typeof synth.prefetchAhead === "function") synth.prefetchAhead(texts, v); else synth.prefetch(texts[0], v); } }
    },
    emit: function (tabId, frameId, event, documentId) { try { var p = chrome.runtime.sendMessage({ ra: "piper-host-ev", tabId: tabId, frameId: frameId, documentId: documentId || null, event: event }); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
    allowedVoice: function (voiceId) { return !!find(voiceId); }  // listed Piper voices only; speak() itself refuses a voice that is not stored (no download, no fallback)
  });
  // A port to the background lets it learn when this document goes away (idle close) and end sessions with an error, never a replay.
  (function link() { try { var port = chrome.runtime.connect({ name: "piper-host" }); port.onDisconnect.addListener(function () { setTimeout(link, 250); }); } catch (e) {} })();
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || msg.ra !== "piper-host") return;
    if (!sender || sender.id !== chrome.runtime.id || sender.tab) return; // only the extension's own background, never a content script
    try { sendResponse({ ok: true }); } catch (e) {} // an answer means "delivered": the background retries only when nobody was listening yet
    if (msg.op === "tabClosed") { if (Number.isInteger(msg.tabId)) host.tabClosed(msg.tabId); return; }
    host.handle(msg.msg, msg.sender);
  });
})();
