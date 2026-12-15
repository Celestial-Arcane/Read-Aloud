"use strict";
// Unit tests for three small Piper failure-path fixes. The functions live inside browser/worker scripts that
// cannot be required, so each is cut out of its source by name (brace matching) and run in a vm sandbox.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function cut(file, name) {
  const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r\n/g, "\n");
  let start = src.indexOf("function " + name + "(");
  if (start < 0) start = src.indexOf("var " + name + " = function (");
  if (start < 0) start = src.indexOf("var " + name + " = function(");
  assert.ok(start >= 0, name + " not found in " + file);
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) break;
  }
  return src.slice(start, i + 1);
}
function load(file, names, globals) {
  const ctx = vm.createContext(Object.assign({ Promise, String }, globals || {}));
  vm.runInContext(names.map((n) => cut(file, n)).join("\n"), ctx);
  return ctx;
}

test("crash note: names the crash reason and offers no download", () => {
  const { crashNoteText } = load("piper/shim.js", ["crashNoteText"]);
  const t = crashNoteText({ name: "Amy" }, "out of memory");
  assert.match(t, /Amy could not start/);
  assert.match(t, /Piper worker stopped \(out of memory\)/);
  assert.doesNotMatch(t, /Press Download now|not downloaded yet/);
});

test("shim: notStored shows the crash note only while a worker crash is recorded, and a new worker clears it", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "piper/shim.js"), "utf8");
  assert.match(src, /if \(P\.workerError\) \{ show\(crashNoteText\(v, P\.workerError\), \{ cx: true \}\); return; \}/);
});

// The second half of the test above used to match the single-worker source text. What it protects is behaviour:
// a worker crash stays recorded until a NEW worker is constructed, and constructing one clears it. The worker
// is now built by makeWorker() and handed out by getWorker(), so the behaviour is exercised on those instead.
function poolCtx(extra) {
  const made = [];
  class FakeWorker { constructor(url) { this.url = url; this.terminated = false; made.push(this); } terminate() { this.terminated = true; } }
  const handleWMsg = function onMsg() {}, handleWErr = function onErr() {};
  const P = { workerError: null };
  const g = Object.assign({ P, ROOT: "root/", Worker: FakeWorker, handleWMsg, handleWErr, pool: [], poolRR: 0, worker: null, POOL_MAX: 2, cur: null,
    wcb: {}, msgAt: {}, UI: { fail() {} }, console: { log() {} },
    navigator: { hardwareConcurrency: 1 }, SharedArrayBuffer: undefined, browser: undefined }, extra || {});
  const ctx = load("piper/shim.js", ["poolSize", "makeWorker", "getWorker", "killPool", "handleWErr"], g);
  return { ctx, made, P, handleWMsg, handleWErr };
}

test("shim: constructing a worker clears a recorded crash, wires the handlers and owns its errors", () => {
  const { ctx, made, P } = poolCtx();
  P.workerError = "out of memory";
  const w = ctx.makeWorker();
  assert.equal(P.workerError, null);
  assert.equal(made.length, 1);
  assert.equal(w.url, "root/worker.js");
  assert.equal(typeof w.onmessage, "function");
  assert.equal(typeof w.onerror, "function");
  // the error handler belongs to this worker: it records the crash and takes the dead worker out
  w.onerror({ message: "boom" });
  assert.match(String(P.workerError), /boom/);
  assert.equal(w.terminated, true);
});

test("shim: handing out an existing worker does not clear a recorded crash; only a new worker does", () => {
  const { ctx, made, P } = poolCtx();
  const first = ctx.getWorker();
  assert.equal(made.length, 1);
  P.workerError = "out of memory";
  const again = ctx.getWorker();
  assert.equal(again, first);
  assert.equal(made.length, 1);
  assert.equal(P.workerError, "out of memory");
  ctx.killPool();
  ctx.getWorker();
  assert.equal(made.length, 2);
  assert.equal(P.workerError, null);
});

test("shim: the pool is two workers only where it was measured, and exactly one everywhere else", () => {
  const ff = { runtime: { getBrowserInfo() {} } };
  const size = (hc, sab, br) => poolCtx({ navigator: { hardwareConcurrency: hc }, SharedArrayBuffer: sab, browser: br }).ctx.poolSize();
  assert.equal(size(4, undefined, ff), 2);
  assert.equal(size(8, undefined, ff), 2);
  assert.equal(size(3, undefined, ff), 1);
  assert.equal(size(1, undefined, ff), 1);
  assert.equal(size(4, function SharedArrayBuffer() {}, ff), 1);
  assert.equal(size(4, undefined, undefined), 1);
  assert.equal(size(4, undefined, {}), 1);
});

// Measured on the real builds: a Chromium extension page exposes a browser object with a runtime
// property too (typeof browser "object", browser.runtime present), so the namespace alone does not
// tell Firefox from Chromium. runtime.getBrowserInfo is the Firefox-only API: a function in Firefox
// 153, absent in Chromium 160. These cases pin that, including the one that matters here, Chromium
// with shared memory absent, which must still run a single worker.
test("shim: a Chromium-like namespace is not Firefox, even with shared memory absent", () => {
  const size = (hc, sab, br) => poolCtx({ navigator: { hardwareConcurrency: hc }, SharedArrayBuffer: sab, browser: br }).ctx.poolSize();
  assert.equal(size(4, undefined, { runtime: {} }), 1);
  assert.equal(size(4, undefined, { runtime: { getBrowserInfo: 1 } }), 1);
  assert.equal(size(4, undefined, { runtime: { getBrowserInfo: "function" } }), 1);
  assert.equal(size(4, undefined, { runtime: { getBrowserInfo() {} } }), 2);
});

// A sandbox for the synthesis path itself: fake workers, fake time, so the stall watchdog can be
// driven deterministically instead of waiting half a minute.
function predictCtx(extra) {
  const made = [];
  class FakeWorker { constructor(url) { this.url = url; this.terminated = false; this.__jobs = []; this.posted = []; made.push(this); } terminate() { this.terminated = true; } postMessage(m) { this.posted.push(m); } }
  let now = 1000; const timers = [];
  const P = { workerError: null, pf: {} };
  const g = Object.assign({ P, ROOT: "root/", Worker: FakeWorker, pool: [], poolRR: 0, worker: null, POOL_MAX: 2, wcb: {}, msgAt: {}, wid: 0, cur: null,
    lastMsg: 0, allow: {}, UI: { ready() {}, progress() {}, phase() {}, fail() {} }, console: { log() {} },
    setInterval: (fn) => { timers.push(fn); return timers.length; }, clearInterval: () => {},
    Date: { now: () => now },
    navigator: { hardwareConcurrency: 4 }, SharedArrayBuffer: undefined, browser: { runtime: { getBrowserInfo() {} } } }, extra || {});
  const ctx = load("piper/shim.js", ["poolSize", "makeWorker", "getWorker", "killPool", "wpredict", "handleWMsg", "handleWErr"], g);
  return { ctx, made, P, timers, tick: (ms) => { now += ms; timers.forEach((f) => f()); } };
}

test("shim: the stall watchdog is per job, so a silent worker still trips while the other keeps talking", async () => {
  const { ctx, made, tick } = predictCtx({ cur: { src: {} } });
  const c1 = ctx.wpredict("v", "hi", false).then(() => "resolved", (e) => e.message);
  const c2 = ctx.wpredict("v", "hi", false).then(() => "resolved", (e) => e.message);
  assert.equal(made.length, 2, "two workers, one job each");
  tick(15000);
  ctx.handleWMsg({ data: { id: 2, prog: "still working" } });
  tick(16000);
  assert.match(await c1, /stopped responding/, "the silent worker's job trips its own watchdog");
  let settled2 = "pending";
  c2.then((v) => { settled2 = v; });
  await Promise.resolve();
  assert.equal(settled2, "pending", "the job whose worker is talking is not cancelled by the other one's silence");
});

test("shim: a dead worker rejects only its own job and leaves the pool", async () => {
  const { ctx, made } = predictCtx({ cur: { src: {} } });
  const c1 = ctx.wpredict("v", "hi", false).then(() => "resolved", (e) => e.message);
  const c2 = ctx.wpredict("v", "hi", false).then(() => "resolved", (e) => e.message);
  const [a, b] = made;
  a.onerror({ message: "boom" });
  assert.match(await c1, /worker error: boom/);
  assert.equal(a.terminated, true);
  let settled2 = "pending";
  c2.then((v) => { settled2 = v; });
  await Promise.resolve();
  assert.equal(settled2, "pending", "the other worker's job is untouched");
  assert.equal(ctx.pool.indexOf(a), -1, "the dead worker is out of the pool");
  assert.ok(ctx.pool.indexOf(b) >= 0, "the live worker stays");
});

test("shim: the pool reuses an idle worker, grows only once a sentence plays, and posts a job behind an in-flight load", () => {
  const { ctx, made } = poolCtx({ navigator: { hardwareConcurrency: 4 }, browser: { runtime: { getBrowserInfo() {} } } });
  const a = ctx.getWorker();
  assert.equal(made.length, 1, "an idle worker is reused rather than duplicated");
  assert.equal(ctx.getWorker(), a, "both idle: the same worker, no alternation for its own sake");
  // a busy worker while nothing is playing: the job waits on that worker, no second one is built
  a.__jobs.push(99);
  assert.equal(ctx.getWorker(), a, "a job before playback waits on the worker that is there");
  assert.equal(made.length, 1, "no second worker is built during the first sentence");
  // once a sentence is playing, the pool grows to two, which is the whole point of the pool
  const b = ctx.getWorker(false, true);
  assert.equal(made.length, 2, "a playing sentence lets the pool grow");
  assert.notEqual(a, b);
  // both busy: still a pool member, never a third worker
  b.__jobs.push(98);
  assert.equal([a, b].includes(ctx.getWorker(false, true)), true, "every worker busy: still a pool member, never a third");
  // one busy again: the idle worker takes the job
  a.__jobs.length = 0;
  assert.equal(ctx.getWorker(), a, "the idle worker takes the job");
  // a load is not a reason to build another worker: the job waits behind the load on that same worker
  a.__jobs.push(1); a.__loading = 1;
  assert.equal(ctx.getWorker(), a, "a worker busy only with a load takes the job behind its load");
  a.__loading = 0; a.__jobs.length = 0; b.__jobs.length = 0;
  ctx.killPool();
  assert.ok(made.every((w) => w.terminated));
  assert.equal(ctx.getWorker().terminated, false);
  assert.equal(made.length, 3);
});

test("persistFresh: a failed write removes what this call created and rethrows", async () => {
  const removed = [], written = [];
  const writeStored = (d, n) => { written.push(n); return n === "v.onnx" ? Promise.reject(new Error("boom")) : Promise.resolve(); };
  const removeStored = (d, n) => { removed.push(n); return Promise.resolve(); };
  const { persistFresh } = load("piper/worker.js", ["persistFresh"], { writeStored, removeStored });
  await assert.rejects(persistFresh({}, { fresh: true }, { fresh: true }, "v.onnx.json", "v.onnx", 1, 2), /boom/);
  assert.deepEqual(written, ["v.onnx.json", "v.onnx"]);
  assert.deepEqual(removed.sort(), ["v.onnx", "v.onnx.json"]);
});

test("persistFresh: success removes nothing; copies that were not fresh are never removed", async () => {
  const removed = [];
  const ok = () => Promise.resolve();
  const removeStored = (d, n) => { removed.push(n); return Promise.resolve(); };
  let ctx = load("piper/worker.js", ["persistFresh"], { writeStored: ok, removeStored });
  await ctx.persistFresh({}, { fresh: true }, { fresh: true }, "j", "m", 1, 2);
  assert.deepEqual(removed, []);
  ctx = load("piper/worker.js", ["persistFresh"], { writeStored: (d, n) => (n === "m" ? Promise.reject(new Error("x")) : Promise.resolve()), removeStored });
  await assert.rejects(ctx.persistFresh({}, { fresh: false }, { fresh: true }, "j", "m", 1, 2), /x/);
  assert.deepEqual(removed, ["m"]);
});

test("errorText and shortErr: a full storage quota is named, other errors unchanged", () => {
  const { errorText } = load("piper/worker.js", ["errorText"]);
  const q = Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" });
  assert.match(errorText(q), /^storage quota exceeded: /);
  assert.match(errorText({ name: "QuotaExceededError", message: "" }), /^storage quota exceeded/);
  assert.equal(errorText(new Error("HTTP 404")), "HTTP 404");
  const { shortErr } = load("shared/voice-dropdown.js", ["shortErr"]);
  assert.match(shortErr(errorText(q)), /no storage space left.*quota/);
  assert.equal(shortErr("HTTP 503"), "the server answered HTTP 503");
  assert.equal(shortErr("something odd"), "the download stopped");
  assert.equal(shortErr("the downloaded file does not match the expected checksum"), "the file did not match its checksum");
});

test("after: no 'Press Play' when the failure came mid-speech (reading carries on); kept otherwise", () => {
  const ctx = load("piper/shim.js", ["after", "sysName"], { sel: { options: [{ textContent: "Google Deutsch (de-DE, local)" }], selectedIndex: 0 } });
  assert.equal(ctx.after("restored", true), "Switched back to Google Deutsch.");
  assert.equal(ctx.after("restored", false), "Switched back to Google Deutsch. Press Play to continue.");
  assert.equal(ctx.after("restored"), "Switched back to Google Deutsch. Press Play to continue.");
  assert.equal(ctx.after("none", true), "Pick a voice to continue.");
  const src = fs.readFileSync(path.join(__dirname, "..", "piper/shim.js"), "utf8");
  assert.match(src, /var mid = busy\(\);[^]*?disposeAll\(\); state = "error"; var r = revert\(\); show\(m \+ "\. " \+ after\(r, mid\)/);
});
