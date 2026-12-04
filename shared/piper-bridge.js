/*
 * ReadAloud Piper bridge protocol (SCRATCH, not wired into the extension).
 * Pure logic, no browser API, so it runs in a content script, an extension page and Node tests.
 * A web page reads through the page-side proxy synth; the host (extension origin) owns the
 * Piper engine. A session is bound to the sender's tab id + frame id and a client-chosen session id;
 * every message is validated (shape, size, ranges, lifecycle) and events go only back to the owner.
 * Nothing is stored. A missing or failing voice yields an error event, never another voice.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.RAPiperBridge = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var MAX_TEXT = 4000;
  var SID_RE = /^[0-9a-f]{32}$/;
  var VOICE_RE = /^piper:[a-z]{2}_[A-Z]{2}-[a-z0-9]+-(low|medium|high)$/;
  var OPS = { open: 1, speak: 1, prefetch: 1, cancel: 1, pause: 1, resume: 1, close: 1 };

  var MAX_LIST = 3, MAX_KEEP = 4, MAX_LIST_CHARS = MAX_TEXT * 2;
  /* A list of texts (look-ahead window or keep window): every element obeys the same bounds as a single text; a malformed list rejects the whole message. */
  function cleanList(arr, maxLen) {
    if (!Array.isArray(arr)) return null;
    var out = [], used = 0;
    for (var i = 0; i < arr.length && out.length < maxLen; i++) {
      var t = arr[i]; if (typeof t !== "string" || !t.trim() || t.length > MAX_TEXT) return null;
      if (used + t.length > MAX_LIST_CHARS) break;
      out.push(t); used += t.length;
    }
    return out;
  }
  function num(v, lo, hi, dflt) { return typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? v : dflt; }

  /* validate returns a clean message or null; unknown fields are dropped. */
  function validate(m) {
    if (!m || typeof m !== "object" || m.ra !== "piper" || !OPS[m.op] || typeof m.sid !== "string" || !SID_RE.test(m.sid)) return null;
    var out = { ra: "piper", op: m.op, sid: m.sid };
    if (m.op === "speak" || m.op === "prefetch") {
      if (typeof m.text !== "string" || !m.text.trim() || m.text.length > MAX_TEXT) return null;
      if (typeof m.voiceId !== "string" || !VOICE_RE.test(m.voiceId)) return null;
      out.text = m.text; out.voiceId = m.voiceId;
      if (m.op === "speak") {
        if (!(Number.isInteger(m.seq) && m.seq >= 0 && m.seq < 1e9)) return null;
        out.seq = m.seq; out.rate = num(m.rate, 0.1, 10, 1); out.pitch = num(m.pitch, 0, 2, 1);
      } else if (m.texts !== undefined) { var ts = cleanList(m.texts, MAX_LIST); if (!ts) return null; if (ts.length) { out.texts = ts; out.text = ts[0]; } } /* an old host reads only text: it must be the first window text */
    } else if (m.op === "cancel" && m.keep !== undefined) { var kp = cleanList(m.keep, MAX_KEEP); if (kp && kp.length) out.keep = kp; } /* a bad keep never rejects the cancel: it becomes a plain cancel (everything dropped), the safe reading */
    return out;
  }

  /* Host side. env: { createUtterance(text, voiceId, rate, pitch) -> utter, synth {speak,cancel,pause,resume,prefetch(text, voiceId)},
     emit(tabId, frameId, event, documentId), allowedVoice(voiceId) -> bool (stored/known voices only) }. */
  function createHost(env) {
    var sessions = {}; // key tab:frame -> { sid, seq }
    function key(s) { return s.tabId + ":" + s.frameId; }
    function validSender(s) { return !!s && Number.isInteger(s.tabId) && s.tabId >= 0 && Number.isInteger(s.frameId) && s.frameId >= 0; }
    function end(k) { if (sessions[k]) { delete sessions[k]; try { env.synth.cancel(); } catch (e) {} } }
    function current() { var ks = Object.keys(sessions); return ks.length ? sessions[ks[0]] : null; }
    function handle(raw, sender) {
      if (!validSender(sender)) return { ok: false, reason: "bad-sender" };
      var m = validate(raw);
      if (!m) return { ok: false, reason: "bad-message" };
      var k = key(sender), s = sessions[k];
      if (m.op === "open") {
        // One reader at a time: a new session replaces any other one (the older tab gets an error event).
        Object.keys(sessions).forEach(function (o) { if (o !== k) { var old = sessions[o]; var p = o.split(":"); end(o); env.emit(+p[0], +p[1], { ra: "piper-ev", sid: old.sid, ev: "closed" }, old.documentId); } });
        if (s) end(k);
        sessions[k] = { sid: m.sid, seq: -1, tabId: sender.tabId, frameId: sender.frameId, documentId: sender.documentId || null };
        return { ok: true };
      }
      if (!s || s.sid !== m.sid || s.documentId !== (sender.documentId || null)) return { ok: false, reason: "no-session" };
      if (m.op === "close" || m.op === "cancel") { if (m.op === "close") end(k); else { s.seq = -1; try { if (m.keep) env.synth.cancel({ keep: m.keep }); else env.synth.cancel(); } catch (e) {} } return { ok: true }; }
      if (m.op === "pause") { env.synth.pause(); return { ok: true }; }
      if (m.op === "resume") { env.synth.resume(); return { ok: true }; }
      if (!env.allowedVoice(m.voiceId)) {
        if (m.op === "speak") env.emit(s.tabId, s.frameId, { ra: "piper-ev", sid: s.sid, seq: m.seq, ev: "error", error: "voice-not-available" }, s.documentId || null);
        return { ok: false, reason: "voice-not-available" }; // no fallback voice, no download
      }
      if (m.op === "prefetch") { if (m.texts && typeof env.synth.prefetchAhead === "function") env.synth.prefetchAhead(m.texts, m.voiceId); else env.synth.prefetch(m.text, m.voiceId); return { ok: true }; }
      s.seq = m.seq;
      var u = env.createUtterance(m.text, m.voiceId, m.rate, m.pitch), mine = m.seq, sid = s.sid;
      var epochToken = {}; s.epochToken = epochToken;
      var didStart = false, terminal = false;
      function live() { var c = sessions[k]; return c && c === s && c.epochToken === epochToken && c.sid === sid && c.seq === mine && !terminal; }
      u.onstart = function () { if (didStart) return; didStart = true; if (live()) env.emit(s.tabId, s.frameId, { ra: "piper-ev", sid: sid, seq: mine, ev: "start" }, s.documentId || null); };
      u.onend = function () { if (!live()) return; terminal = true; env.emit(s.tabId, s.frameId, { ra: "piper-ev", sid: sid, seq: mine, ev: "end" }, s.documentId || null); };
      u.onerror = function (e) { if (!live()) return; terminal = true; env.emit(s.tabId, s.frameId, { ra: "piper-ev", sid: sid, seq: mine, ev: "error", error: (e && e.error) === "interrupted" ? "interrupted" : (e && e.notstored) ? "piper-not-stored" : "piper-failed" }, s.documentId || null); };
      env.synth.speak(u);
      return { ok: true };
    }
    function tabClosed(tabId) { Object.keys(sessions).forEach(function (o) { if (o.indexOf(tabId + ":") === 0) end(o); }); }
    return { handle: handle, tabClosed: tabClosed, _sessions: sessions, _current: current };
  }

  /* Page side proxy. send(msg) posts to the extension; deliver(event) must be called with each event addressed to this page. */
  function createProxy(env) {
    var sid = env.newSid(), seq = 0, cur = null, opened = false, revoked = false;
    function open() { if (!opened && !revoked) { opened = true; env.send({ ra: "piper", op: "open", sid: sid }); } }
    var proxy = {
      sid: sid,
      speak: function (u) {
        if (revoked) return; // this page lost ownership: it may not re-open or speak until the user starts a new read
        open(); cur = { seq: ++seq, u: u };
        env.send({ ra: "piper", op: "speak", sid: sid, seq: cur.seq, text: u.text, voiceId: u.voice && u.voice.piperId ? "piper:" + u.voice.piperId : "", rate: u.rate, pitch: u.pitch });
      },
      prefetch: function (text, voice) { if (!revoked && voice && voice.piperId) { open(); env.send({ ra: "piper", op: "prefetch", sid: sid, text: text, voiceId: "piper:" + voice.piperId }); } },
      prefetchAhead: function (texts, voice) { if (!revoked && voice && voice.piperId && Array.isArray(texts) && texts.length && texts[0]) { open(); env.send({ ra: "piper", op: "prefetch", sid: sid, text: texts[0], texts: texts.slice(0, MAX_LIST), voiceId: "piper:" + voice.piperId }); } },
      lookahead: MAX_LIST,
      cancel: function (o) { cur = null; if (opened) { var c = { ra: "piper", op: "cancel", sid: sid }; if (o && Array.isArray(o.keep) && o.keep.length) c.keep = o.keep.slice(0, MAX_KEEP); env.send(c); } },
      pause: function () { if (opened) env.send({ ra: "piper", op: "pause", sid: sid }); },
      resume: function () { if (opened) env.send({ ra: "piper", op: "resume", sid: sid }); },
      reactivate: function () { revoked = false; },
      isRevoked: function () { return revoked; },
      close: function () { cur = null; if (opened) { opened = false; env.send({ ra: "piper", op: "close", sid: sid }); } },
      deliver: function (ev) {
        if (!ev || ev.ra !== "piper-ev" || ev.sid !== sid) return;
        if (ev.ev === "closed") { cur = null; opened = false; revoked = true; if (env.onClosed) { try { env.onClosed(); } catch (e) {} } return; }
        if (ev.ev === "error" && ev.seq === undefined) { opened = false; var c0 = cur; cur = null; if (c0 && env.onHostLost) { try { env.onHostLost(); } catch (e) {} } if (c0 && c0.u.onerror) c0.u.onerror({ error: ev.error }); return; } // the host is gone (restart or unload): fail the reading utterance and re-open on the next speak
        if (!cur || ev.seq !== cur.seq) return; // stale event from a replaced utterance
        var u = cur.u;
        if (ev.ev === "start" && u.onstart) u.onstart({});
        else if (ev.ev === "end") { cur = null; if (u.onend) u.onend({}); }
        else if (ev.ev === "error") { cur = null; if (u.onerror) u.onerror({ error: ev.error }); }
      }
    };
    return proxy;
  }

  return { validate: validate, createHost: createHost, createProxy: createProxy, MAX_TEXT: MAX_TEXT };
});
