/*
 * ReadAloud Piper router (PROTOTYPE). Runs in the extension background. Pure logic with an injected environment so the same code
 * runs in the service worker and in Node tests. It trusts only the runtime's sender objects, never payload identity:
 *  - page commands: sender must be our extension, a content script (has a tab and frame); identity = tab id + frame id + document id.
 *  - host events: sender must be our offscreen document (no tab, our URL); the event must name the same tab, frame and document as the session.
 * Caps: sessions, text length (bridge validate), speak/prefetch rate per session, outstanding messages per session.
 * Nothing is replayed after the host goes away: sessions end with an error event, and the page decides what to do.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.RAPiperRouter = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var MAX_SESSIONS = 1, MAX_RATE = 24, RATE_MS = 10000, MAX_PENDING = 6;

  function create(env) {
    var B = env.bridge, sessions = {}, now = env.now || Date.now;
    function key(s) { return s.tabId + ":" + s.frameId; }
    function save() { if (env.save) { try { env.save(sessions); } catch (e) {} } }
    function drop(k) { delete sessions[k]; save(); }
    function fromContent(sender) {
      if (!sender || sender.id !== env.runtimeId || !sender.tab || !Number.isInteger(sender.tab.id) || !Number.isInteger(sender.frameId)) return null;
      if (typeof sender.url !== "string" || !/^https?:\/\//i.test(sender.url)) return null; // only web pages (http/https); an extension page open in a tab, file:, about: and the like are not pages being read
      return { tabId: sender.tab.id, frameId: sender.frameId, documentId: sender.documentId || null };
    }
    function fromHost(sender) { return !!sender && sender.id === env.runtimeId && !sender.tab && typeof sender.url === "string" && sender.url.indexOf(env.hostUrl) === 0; }
    function speakFail(s, msg) { if (msg.op === "speak") env.sendEv(s, { ra: "piper-ev", sid: msg.sid, seq: msg.seq, ev: "error", error: "piper-failed" }); }

    function onPage(raw, sender) {
      var s = fromContent(sender); if (!s) return "bad-sender";
      var m = B.validate(raw); if (!m) return "bad-message";
      var k = key(s), cur = sessions[k];
      if (m.op === "open") {
        // One reader at a time (same rule as the host): a new owner closes every other session first, so there is no shared voice or audio overlap.
        Object.keys(sessions).forEach(function (o) { if (o !== k) { var old = sessions[o]; delete sessions[o]; env.sendEv(old.sender, { ra: "piper-ev", sid: old.sid, ev: "closed" }); } });
        sessions[k] = { sid: m.sid, sender: s, pending: 0, stamps: [] }; save();
      } else if (!cur || cur.sid !== m.sid || cur.sender.documentId !== s.documentId) return "no-session";
      else if (m.op === "speak" || m.op === "prefetch") {
        var t = now(); cur.stamps = cur.stamps.filter(function (x) { return t - x < RATE_MS; });
        if (cur.stamps.length >= MAX_RATE || cur.pending >= MAX_PENDING) { speakFail(s, m); return "rate-limited"; }
        cur.stamps.push(t);
      }
      if (m.op === "close") drop(k);
      var sess = sessions[k] || cur;
      if (sess) sess.pending++;
      var first = m.op === "open" ? env.ensureHost().then(function () {}) : env.ensureHost().then(function (fresh) {
        // A fresh host has no sessions: re-open only THIS session (never other sessions, never earlier text).
        if (fresh) return env.postHost(s, { ra: "piper", op: "open", sid: m.sid });
      });
      first.then(function () { return env.postHost(s, m); }).then(function () { if (sess) sess.pending--; }, function () { if (sess) sess.pending--; speakFail(s, m); });
      return "ok";
    }

    function onHostEvent(msg, sender) {
      if (!fromHost(sender)) return "bad-sender";
      var ev = msg && msg.event; if (!ev || typeof ev !== "object") return "bad-event";
      var k = msg.tabId + ":" + msg.frameId, sess = sessions[k];
      if (!sess || sess.sid !== ev.sid) return "no-session";
      if ((msg.documentId || null) !== (sess.sender.documentId || null)) return "wrong-document";
      if (ev.ev === "closed") drop(k);
      env.sendEv(sess.sender, ev); return "ok";
    }

    // The offscreen document went away (idle close or crash): tell every owner, drop the sessions, replay nothing.
    function hostGone() {
      Object.keys(sessions).forEach(function (k) { var s = sessions[k]; env.sendEv(s.sender, { ra: "piper-ev", sid: s.sid, ev: "error", error: "piper-failed" }); });
      sessions = {}; save();
    }
    function endTab(tabId) {
      var had = false; Object.keys(sessions).forEach(function (k) { if (sessions[k].sender.tabId === tabId) { delete sessions[k]; had = true; } });
      if (had) { save(); if (env.tabClosed) env.tabClosed(tabId); }
    }
    // Saved sessions hold routing data only (sid, tab, frame, documentId). A restored one is used only if the live document still answers for that sid.
    function restore(saved) {
      if (!saved || typeof saved !== "object" || !env.validate) return Promise.resolve();
      return Promise.all(Object.keys(saved).map(function (k) {
        var v = saved[k]; if (!v || !v.sid || !v.sender || sessions[k]) return null;
        return Promise.resolve(env.validate(v.sender, v.sid)).then(function (ok) { if (ok && !sessions[k]) sessions[k] = { sid: v.sid, sender: v.sender, pending: 0, stamps: [] }; }, function () {});
      })).then(function () { save(); });
    }
    return { onPage: onPage, onHostEvent: onHostEvent, hostGone: hostGone, endTab: endTab, restore: restore, _sessions: function () { return sessions; } };
  }
  return { create: create, MAX_SESSIONS: MAX_SESSIONS, MAX_RATE: MAX_RATE, MAX_PENDING: MAX_PENDING };
});
