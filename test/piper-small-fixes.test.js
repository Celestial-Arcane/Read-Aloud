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
  const start = src.indexOf("function " + name + "(");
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
  const g = Object.assign({ P, ROOT: "root/", Worker: FakeWorker, handleWMsg, handleWErr, pool: [], poolRR: 0, worker: null, POOL_MAX: 2,
    navigator: { hardwareConcurrency: 1 }, SharedArrayBuffer: undefined, browser: undefined }, extra || {});
  const ctx = load("piper/shim.js", ["poolSize", "makeWorker", "getWorker", "killPool"], g);
  return { ctx, made, P, handleWMsg, handleWErr };
}

test("shim: constructing a worker clears a recorded crash and wires the handlers to the shipped file", () => {
  const { ctx, made, P, handleWMsg, handleWErr } = poolCtx();
  P.workerError = "out of memory";
  const w = ctx.makeWorker();
  assert.equal(P.workerError, null);
  assert.equal(made.length, 1);
  assert.equal(w.url, "root/worker.js");
  assert.equal(w.onmessage, handleWMsg);
  assert.equal(w.onerror, handleWErr);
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

test("shim: with a pool of two, the second worker is built once and requests then alternate; killPool terminates every worker", () => {
  const { ctx, made } = poolCtx({ navigator: { hardwareConcurrency: 4 }, browser: { runtime: { getBrowserInfo() {} } } });
  const a = ctx.getWorker(), b = ctx.getWorker(), c = ctx.getWorker(), d = ctx.getWorker();
  assert.equal(made.length, 2);
  assert.notEqual(a, b);
  assert.equal(c, a);
  assert.equal(d, b);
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
