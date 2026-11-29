"use strict";
const test = require("node:test"), assert = require("node:assert");
const B = require("../shared/piper-bridge.js"), R = require("../shared/piper-router.js");
const HOST = "chrome-extension://abc/piper/host.html", ID = "abc";
const SID = "0123456789abcdef0123456789abcdef", SID2 = "fedcba9876543210fedcba9876543210";
const V = "piper:en_US-lessac-high";
function mk(over) {
  const log = { ev: [], host: [], fresh: false, saved: 0 };
  let t = 1000;
  const r = R.create(Object.assign({ bridge: B, runtimeId: ID, hostUrl: HOST, now: () => t,
    sendEv: (s, ev) => log.ev.push([s, ev]),
    ensureHost: () => { const f = log.fresh; log.fresh = false; return Promise.resolve(f); },
    postHost: (s, m) => { log.host.push([s, m]); return Promise.resolve(); }, save: () => log.saved++ }, over || {}));
  return { r, log, tick: (d) => { t += d; } };
}
const cs = (tab, frame, doc) => ({ id: ID, tab: { id: tab }, frameId: frame, documentId: doc, url: "https://example.com/page" });
const flush = () => new Promise((r) => setImmediate(r));
const speak = (sid, seq, text) => ({ ra: "piper", op: "speak", sid, seq, text: text || "Hello there.", voiceId: V, rate: 1, pitch: 1 });

test("page command identity comes from the sender, not the payload", async () => {
  const { r, log } = mk();
  assert.strictEqual(r.onPage({ ra: "piper", op: "open", sid: SID, tabId: 99, frameId: 9 }, cs(3, 0, "D1")), "ok");
  await flush();
  assert.deepStrictEqual(log.host[0][0], { tabId: 3, frameId: 0, documentId: "D1" });
  assert.strictEqual(log.host[0][1].tabId, undefined);
});
test("rejects: other extension, no tab (extension page), web page without frame, bad shape", () => {
  const { r } = mk();
  const m = { ra: "piper", op: "open", sid: SID };
  assert.strictEqual(r.onPage(m, { id: "evil", tab: { id: 1 }, frameId: 0 }), "bad-sender");
  assert.strictEqual(r.onPage(m, { id: ID, url: "chrome-extension://abc/popup/popup.html" }), "bad-sender");
  assert.strictEqual(r.onPage(m, { id: ID, tab: { id: 1 } }), "bad-sender");
  for (const u of ["chrome-extension://abc/popup/popup.html", "file:///tmp/a.html", "about:blank", "data:text/html,x", "javascript:1", undefined]) assert.strictEqual(r.onPage(m, { id: ID, tab: { id: 1 }, frameId: 0, url: u }), "bad-sender", String(u)); // extension page in a tab was found by the real-browser test
  assert.strictEqual(r.onPage({ ra: "piper", op: "open", sid: "x" }, cs(1, 0)), "bad-message");
  assert.strictEqual(r.onPage({ ra: "piper", op: "speak", sid: SID, seq: 1, text: "x".repeat(4001), voiceId: V }, cs(1, 0)), "bad-message");
});
test("speak without open, wrong sid, wrong document are refused", async () => {
  const { r, log } = mk();
  assert.strictEqual(r.onPage(speak(SID, 1), cs(1, 0, "D")), "no-session");
  r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "D"));
  assert.strictEqual(r.onPage(speak(SID2, 1), cs(1, 0, "D")), "no-session");
  assert.strictEqual(r.onPage(speak(SID, 1), cs(1, 0, "OTHER")), "no-session");
  assert.strictEqual(r.onPage(speak(SID, 1), cs(1, 1, "D")), "no-session"); // another frame
  await flush(); assert.strictEqual(log.host.filter((x) => x[1].op === "speak").length, 0);
});
test("one active owner: a new session closes the older one; no overlap", async () => {
  const { r, log } = mk();
  r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "A")); r.onPage({ ra: "piper", op: "open", sid: SID2 }, cs(2, 0, "B"));
  assert.deepStrictEqual(Object.keys(r._sessions()), ["2:0"]);
  assert.ok(log.ev.some((e) => e[0].tabId === 1 && e[1].ev === "closed" && e[1].sid === SID));
  assert.strictEqual(r.onPage(speak(SID, 1), cs(1, 0, "A")), "no-session"); // the older tab can no longer speak
  assert.strictEqual(r.onPage(speak(SID2, 1), cs(2, 0, "B")), "ok");
  await flush();
});
test("rate and pending caps", async () => {
  const m2 = mk(); m2.r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "D"));
  let ok = 0, lim = 0; for (let i = 1; i <= 40; i++) { const x = m2.r.onPage(speak(SID, i), cs(1, 0, "D")); if (x === "ok") ok++; if (x === "rate-limited") lim++; }
  assert.ok(ok <= R.MAX_PENDING && lim > 0, "ok=" + ok + " lim=" + lim);
  assert.ok(m2.log.ev.some((e) => e[1].error === "piper-failed")); // refused speak tells the page, no other voice
  const m3 = mk({ postHost: () => new Promise(() => {}) }); m3.r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "D"));
  let pend = 0; for (let i = 1; i <= 20; i++) if (m3.r.onPage({ ra: "piper", op: "prefetch", sid: SID, text: "a b", voiceId: V }, cs(1, 0, "D")) === "ok") pend++;
  assert.ok(pend <= R.MAX_PENDING + 1, "pending " + pend);
});
test("saved sessions hold routing data only, never page text", () => {
  let saved = null; const { r } = mk({ save: (s) => { saved = JSON.parse(JSON.stringify(s)); } });
  r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "A")); r.onPage(speak(SID, 1, "secret page words"), cs(1, 0, "A"));
  assert.ok(!/secret page words/.test(JSON.stringify(saved)) || false, "text must not be saved");
});
test("rate window slides: allowed again later", () => {
  const { r, tick } = mk(); r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "D"));
  let n = 0; for (let i = 1; i <= 30; i++) { const x = r.onPage({ ra: "piper", op: "prefetch", sid: SID, text: "a b", voiceId: V }, cs(1, 0, "D")); if (x === "ok") n++; }
  assert.ok(n <= R.MAX_RATE); tick(11000);
  r._sessions()["1:0"].pending = 0;
  assert.strictEqual(r.onPage({ ra: "piper", op: "prefetch", sid: SID, text: "a b", voiceId: V }, cs(1, 0, "D")), "ok");
});
test("host events: only our offscreen page, same tab frame document, same sid", () => {
  const { r, log } = mk(); r.onPage({ ra: "piper", op: "open", sid: SID }, cs(2, 0, "DOC"));
  const hostS = { id: ID, url: HOST };
  const e = (o) => Object.assign({ ra: "piper-host-ev", tabId: 2, frameId: 0, documentId: "DOC", event: { ra: "piper-ev", sid: SID, seq: 1, ev: "start" } }, o || {});
  assert.strictEqual(r.onHostEvent(e(), { id: ID, url: "chrome-extension://abc/popup/popup.html" }), "bad-sender");
  assert.strictEqual(r.onHostEvent(e(), { id: ID, url: HOST, tab: { id: 2 } }), "bad-sender"); // a content script cannot claim to be the host
  assert.strictEqual(r.onHostEvent(e(), { id: "evil", url: HOST }), "bad-sender");
  assert.strictEqual(r.onHostEvent(e({ documentId: "OTHER" }), hostS), "wrong-document");
  assert.strictEqual(r.onHostEvent(e({ tabId: 9 }), hostS), "no-session");
  assert.strictEqual(r.onHostEvent(e({ event: { ra: "piper-ev", sid: SID2, ev: "start" } }), hostS), "no-session");
  assert.strictEqual(log.ev.length, 0);
  assert.strictEqual(r.onHostEvent(e(), hostS), "ok"); assert.strictEqual(log.ev.length, 1);
});
test("fresh host (idle expiry): only this session is re-opened, other sessions and old text are not replayed", async () => {
  const { r, log } = mk(); r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "A"));
  await flush(); log.host.length = 0; log.fresh = true;
  r.onPage(speak(SID, 5, "New text only."), cs(1, 0, "A")); await flush();
  assert.deepStrictEqual(log.host.map((x) => x[1].op), ["open", "speak"]);
  assert.strictEqual(log.host.filter((x) => x[1].text && x[1].text !== "New text only.").length, 0);
});
test("host gone: every owner gets an error, sessions are dropped, nothing replayed", async () => {
  const { r, log } = mk(); r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "A")); await flush(); log.host.length = 0;
  r.hostGone(); assert.strictEqual(log.ev.length, 1); assert.strictEqual(log.ev[0][1].error, "piper-failed");
  assert.strictEqual(Object.keys(r._sessions()).length, 0);
  assert.strictEqual(r.onPage(speak(SID, 6), cs(1, 0, "A")), "no-session"); await flush(); assert.strictEqual(log.host.length, 0);
});
test("tab end; restore only sessions whose live document answers", async () => {
  const { r } = mk(); r.onPage({ ra: "piper", op: "open", sid: SID }, cs(1, 0, "A")); r.endTab(1);
  assert.strictEqual(Object.keys(r._sessions()).length, 0);
  const asked = [];
  const m = mk({ validate: (s, sid) => { asked.push(s.documentId); return Promise.resolve(s.documentId === "Z"); } });
  await m.r.restore({ "7:0": { sid: SID, sender: { tabId: 7, frameId: 0, documentId: "Z" } }, "8:0": { sid: SID2, sender: { tabId: 8, frameId: 0, documentId: "STALE" } } });
  assert.deepStrictEqual(asked.sort(), ["STALE", "Z"]);
  assert.deepStrictEqual(Object.keys(m.r._sessions()), ["7:0"]);
  assert.strictEqual(m.r.onPage(speak(SID, 1), cs(7, 0, "Z")), "ok");
  assert.strictEqual(m.r.onPage(speak(SID, 2), cs(7, 0, "Y")), "no-session");
  const n = mk(); await n.r.restore({ "7:0": { sid: SID, sender: { tabId: 7, frameId: 0, documentId: "Z" } } }); // no validator: nothing is trusted
  assert.strictEqual(Object.keys(n.r._sessions()).length, 0);
});
