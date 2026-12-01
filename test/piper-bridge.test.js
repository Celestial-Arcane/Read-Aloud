"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../shared/piper-bridge.js");
const SID = "0123456789abcdef0123456789abcdef", SID2 = "fedcba9876543210fedcba9876543210", V = "piper:en_US-ljspeech-high";
const T1 = { tabId: 1, frameId: 0 }, T2 = { tabId: 2, frameId: 0 }, F1 = { tabId: 1, frameId: 3 };

function rig(opts) {
  opts = opts || {};
  const log = [], events = [], utters = [];
  const host = B.createHost({
    createUtterance: (text, voiceId, rate, pitch) => ({ text, voiceId, rate, pitch }),
    synth: { speak: u => { utters.push(u); log.push("speak:" + u.text); }, cancel: () => log.push("cancel"), pause: () => log.push("pause"), resume: () => log.push("resume"), prefetch: (t, v) => log.push("prefetch:" + t) },
    emit: (tabId, frameId, ev) => events.push([tabId, frameId, ev]),
    allowedVoice: v => (opts.voices || [V]).indexOf(v) >= 0
  });
  return { host, log, events, utters };
}
const msg = (op, extra) => Object.assign({ ra: "piper", op, sid: SID }, extra || {});
const speak = (seq, text) => msg("speak", { seq, text: text || "Hello there.", voiceId: V, rate: 1, pitch: 1 });

test("validate rejects bad shape, size, ids and ranges", () => {
  assert.equal(B.validate(null), null);
  assert.equal(B.validate({ ra: "x", op: "open", sid: SID }), null);
  assert.equal(B.validate(msg("evil")), null);
  assert.equal(B.validate({ ra: "piper", op: "open", sid: "short" }), null);
  assert.equal(B.validate(speak(0, "x".repeat(B.MAX_TEXT + 1))), null);
  assert.equal(B.validate(speak(0, "   ")), null);
  assert.equal(B.validate(msg("speak", { seq: 1, text: "a", voiceId: "piper:../../etc" })), null);
  assert.equal(B.validate(msg("speak", { seq: 1, text: "a", voiceId: "Google US English" })), null);
  assert.equal(B.validate(msg("speak", { seq: -1, text: "a", voiceId: V })), null);
  const ok = B.validate(Object.assign(speak(2), { rate: 99, pitch: "x", extra: "dropped" }));
  assert.equal(ok.rate, 1); assert.equal(ok.pitch, 1); assert.equal(ok.extra, undefined);
});

test("messages from a missing or malformed sender are refused", () => {
  const r = rig();
  assert.equal(r.host.handle(msg("open"), undefined).reason, "bad-sender");
  assert.equal(r.host.handle(msg("open"), { tabId: -1, frameId: 0 }).reason, "bad-sender");
  assert.equal(r.host.handle(msg("open"), { tabId: 1 }).reason, "bad-sender");
  assert.equal(r.log.length, 0);
});

test("speak needs an open session bound to the same tab+frame+sid", () => {
  const r = rig();
  assert.equal(r.host.handle(speak(1), T1).reason, "no-session");
  assert.equal(r.host.handle(msg("open"), T1).ok, true);
  assert.equal(r.host.handle(speak(1), T2).reason, "no-session", "another tab cannot use the session");
  assert.equal(r.host.handle(speak(1), F1).reason, "no-session", "another frame of the same tab cannot");
  assert.equal(r.host.handle(Object.assign(speak(1), { sid: SID2 }), T1).reason, "no-session", "wrong session id");
  assert.equal(r.host.handle(speak(1), T1).ok, true);
  assert.deepEqual(r.log, ["speak:Hello there."]);
});

test("events go only to the owning tab and frame, and stale ones are dropped", () => {
  const r = rig();
  r.host.handle(msg("open"), T1); r.host.handle(speak(1, "one"), T1);
  const u1 = r.utters[0];
  r.host.handle(speak(2, "two"), T1); const u2 = r.utters[1];
  u1.onend(); // superseded utterance
  assert.equal(r.events.length, 0, "stale end ignored");
  u2.onstart(); u2.onend();
  assert.deepEqual(r.events.map(e => [e[0], e[1], e[2].ev, e[2].seq]), [[1, 0, "start", 2], [1, 0, "end", 2]]);
});

test("a voice that is not stored/allowed gives an error event and never speaks (no fallback, no download)", () => {
  const r = rig({ voices: [] });
  r.host.handle(msg("open"), T1);
  assert.equal(r.host.handle(speak(1), T1).reason, "voice-not-available");
  assert.equal(r.log.filter(l => /^speak/.test(l)).length, 0);
  assert.deepEqual(r.events.map(e => e[2].ev + ":" + e[2].error), ["error:voice-not-available"]);
});

test("a second tab opening replaces the first; the older tab is told, old synthesis is cancelled", () => {
  const r = rig();
  r.host.handle(msg("open"), T1); r.host.handle(speak(1), T1);
  assert.equal(r.host.handle(Object.assign(msg("open"), { sid: SID2 }), T2).ok, true);
  assert.ok(r.log.includes("cancel"));
  assert.deepEqual(r.events.map(e => [e[0], e[2].ev]), [[1, "closed"]]);
  assert.equal(r.host.handle(speak(2), T1).reason, "no-session");
});

test("cancel ends current utterance events; closing the tab ends the session", () => {
  const r = rig();
  r.host.handle(msg("open"), T1); r.host.handle(speak(1), T1); const u = r.utters[0];
  r.host.handle(msg("cancel"), T1); u.onend();
  assert.equal(r.events.length, 0, "no end event after cancel");
  r.host.tabClosed(1);
  assert.equal(r.host.handle(speak(2), T1).reason, "no-session");
  assert.equal(Object.keys(r.host._sessions).length, 0);
});

test("pause/resume/prefetch need the session and an allowed voice", () => {
  const r = rig();
  assert.equal(r.host.handle(msg("pause"), T1).reason, "no-session");
  r.host.handle(msg("open"), T1);
  r.host.handle(msg("pause"), T1); r.host.handle(msg("resume"), T1);
  r.host.handle(msg("prefetch", { text: "next", voiceId: V }), T1);
  assert.deepEqual(r.log, ["pause", "resume", "prefetch:next"]);
  const r2 = rig({ voices: [] }); r2.host.handle(msg("open"), T1);
  assert.equal(r2.host.handle(msg("prefetch", { text: "next", voiceId: V }), T1).reason, "voice-not-available");
  assert.equal(r2.log.length, 0);
});

test("proxy synth round trip: events map to the right utterance; stale and foreign events are ignored", () => {
  const sent = []; const p = B.createProxy({ newSid: () => SID, send: m => sent.push(m) });
  const got = []; const mk = n => ({ text: n, voice: { piperId: "en_US-ljspeech-high" }, rate: 1, pitch: 1, onstart: () => got.push(n + ":start"), onend: () => got.push(n + ":end"), onerror: e => got.push(n + ":error:" + e.error) });
  const a = mk("a"), b = mk("b");
  p.speak(a); p.speak(b);
  assert.deepEqual(sent.map(m => m.op + (m.seq || "")), ["open", "speak1", "speak2"]);
  assert.equal(sent[1].voiceId, V);
  p.deliver({ ra: "piper-ev", sid: SID, seq: 1, ev: "end" });
  p.deliver({ ra: "piper-ev", sid: SID2, seq: 2, ev: "end" });
  p.deliver({ ra: "other", sid: SID, seq: 2, ev: "end" });
  assert.deepEqual(got, []);
  p.deliver({ ra: "piper-ev", sid: SID, seq: 2, ev: "start" }); p.deliver({ ra: "piper-ev", sid: SID, seq: 2, ev: "end" });
  assert.deepEqual(got, ["b:start", "b:end"]);
  p.speak(mk("c")); p.deliver({ ra: "piper-ev", sid: SID, seq: 3, ev: "error", error: "piper-failed" });
  assert.deepEqual(got.slice(2), ["c:error:piper-failed"]);
});

test("proxy never sends a non-Piper voice as a Piper id, and cancel drops later events", () => {
  const sent = []; const p = B.createProxy({ newSid: () => SID, send: m => sent.push(m) });
  p.speak({ text: "x", voice: { voiceURI: "Google US English" }, onend() { throw new Error("no"); } });
  assert.equal(sent[1].voiceId, "", "host will reject it (bad-message), no fallback");
  assert.equal(B.validate(sent[1]), null);
  p.cancel(); p.deliver({ ra: "piper-ev", sid: SID, seq: 1, ev: "end" });
});

test("a proxy that was closed by a takeover loses command authority until the user starts a new read", () => {
  const sent = []; let closedCalls = 0;
  const p = B.createProxy({ newSid: () => SID, send: m => sent.push(m), onClosed: () => closedCalls++ });
  const u = { text: "A one.", voice: { piperId: "en_US-ljspeech-high" }, rate: 1, pitch: 1 };
  p.speak(u);
  assert.equal(sent.length, 2); // open + speak
  p.deliver({ ra: "piper-ev", sid: SID, ev: "closed" });
  assert.equal(closedCalls, 1); // the page is told, so it can reset its bar and highlight
  assert.equal(p.isRevoked(), true);
  const n = sent.length;
  p.speak(u); p.prefetch("x", { piperId: "en_US-ljspeech-high" }); p.pause(); p.resume(); p.cancel(); p.close();
  assert.equal(sent.length, n); // stale controls send nothing: they cannot open, speak, pause, skip or stop B
  p.reactivate(); // explicit new read by the user
  p.speak(u);
  assert.deepEqual(sent.slice(n).map(m => m.op), ["open", "speak"]);
});

test("a host-level error (no seq: host restarted or unloaded) fails the reading utterance and the next speak re-opens", () => {
  const sent = []; const got = [];
  let lost = 0; const p = B.createProxy({ newSid: () => SID, send: m => sent.push(m), onHostLost: () => lost++ });
  const mk = n => ({ text: n, voice: { piperId: "en_US-ljspeech-high" }, rate: 1, pitch: 1, onerror: e => got.push(n + ":" + e.error), onend: () => got.push(n + ":end") });
  p.speak(mk("a"));
  p.deliver({ ra: "piper-ev", sid: SID, ev: "error", error: "piper-failed" });
  assert.deepEqual(got, ["a:piper-failed"]); assert.equal(lost, 1); // the page is told so it can show a visible notice
  p.deliver({ ra: "piper-ev", sid: SID, ev: "error", error: "piper-failed" }); // nothing reading: ignored
  assert.deepEqual(got, ["a:piper-failed"]); assert.equal(lost, 1);
  const n = sent.length; p.speak(mk("b"));
  assert.deepEqual(sent.slice(n).map(m => m.op), ["open", "speak"]);
});
