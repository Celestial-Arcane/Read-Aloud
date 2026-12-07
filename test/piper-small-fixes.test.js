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
  assert.match(src, /if \(!worker\) \{ P\.workerError = null; worker = new Worker/);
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
