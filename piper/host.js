/* Offscreen host for Piper right-click reading. Accepts only messages the background forwards (never page or content-script messages),
 * revalidates each one with RAPiperBridge, and sends events back to the background, which routes them to the owning tab and frame. */
(function () {
  "use strict";
  var synth = window.speechSynthesis, B = window.RAPiperBridge;
  function find(voiceId) { var id = String(voiceId).replace(/^piper:/, ""); return synth.getVoices().filter(function (v) { return v.piperId === id; })[0] || null; }
  var host = B.createHost({
    createUtterance: function (text, voiceId, rate, pitch) {
      var u = new window.SpeechSynthesisUtterance(text), v = find(voiceId);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = rate; u.pitch = pitch; return u;
    },
    synth: {
      speak: function (u) { synth.speak(u); }, cancel: function (o) { if (o) synth.cancel(o); else synth.cancel(); }, pause: function () { synth.pause(); }, resume: function () { synth.resume(); },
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
