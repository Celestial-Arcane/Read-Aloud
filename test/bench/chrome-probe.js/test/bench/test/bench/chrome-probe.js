"use strict";
// Chromium probe for the built package. Firefox has gap-bench.js; this answers only the
// Chromium side: does the extension load, what does its reader page see for
// hardwareConcurrency / crossOriginIsolated / SharedArrayBuffer, does audio actually play,
// and how many workers does the shim create. No metrics beyond that.
const { spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const EXT_DIR = path.resolve(process.argv[2]);
const TAG = process.argv[3] || "CHROME1";
const DOC = process.env.DOC || "/tmp/fx-base.txt";
const DRIVER = process.env.CHROMEDRIVER || "chromedriver";
const PORT = 9562, BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function idForPath(p) {
  const h = crypto.createHash("sha256").update(p, "utf8").digest("hex").slice(0, 32);
  return [...h].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}
async function req(method, url, body) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${JSON.stringify(json).slice(0, 400)}`);
  return json;
}
const get = (u) => req("GET", u), post = (u, b) => req("POST", u, b || {});
let SID = null;
const execute = async (script) => (await post(`${BASE}/session/${SID}/execute/sync`, { script, args: [] })).value;
async function findEl(css) { const r = await post(`${BASE}/session/${SID}/element`, { using: "css selector", value: css }); return r.value["element-6066-11e4-a52e-4f735466cecf"]; }
async function click(css) { const e = await findEl(css); await post(`${BASE}/session/${SID}/element/${e}/click`, {}); }
async function waitFor(desc, fn, ms) { const d = Date.now() + ms; let last; while (Date.now() < d) { last = await fn(); if (last) return last; await sleep(250); } throw new Error("TIMEOUT " + desc + " " + JSON.stringify(last)); }
const HOOK = `window.__ev=[];window.__rms=[];
  try { var abs = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function () { try { var b = this.buffer; if (b) { var d = b.getChannelData(0), sum = 0, n = Math.min(d.length, 200000); for (var i = 0; i < n; i++) sum += d[i] * d[i]; window.__rms.push(Math.sqrt(sum / n)); } } catch (e) {} window.__ev.push({p:performance.now(),ev:"start"}); return abs.apply(this, arguments); }; } catch (e) {}
  return "hooked"`;

(async () => {
  const out = { tag: TAG, mode: "chrome" };
  const id = idForPath(EXT_DIR);
  const readerURL = `chrome-extension://${id}/reader/reader.html?pmode=play`;
  const args = ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu",
    `--user-data-dir=/tmp/chrome-prof-${TAG}`, `--load-extension=${EXT_DIR}`, `--disable-extensions-except=${EXT_DIR}`,
    "--autoplay-policy=no-user-gesture-required", "--no-first-run", "--no-default-browser-check"];
  const driver = spawn(DRIVER, [`--port=${PORT}`], { stdio: ["ignore", "ignore", "inherit"] });
  try {
    await waitFor("chromedriver", async () => { try { await get(`${BASE}/status`); return true; } catch (e) { return false; } }, 25000);
    const caps = { alwaysMatch: { browserName: "chrome", "goog:chromeOptions": { args } } };
    const sess = await post(`${BASE}/session`, { capabilities: caps });
    SID = sess.value.sessionId;
    out.extension_id = id;
    await post(`${BASE}/session/${SID}/url`, { url: readerURL });
    await sleep(2500);
    out.url = (await get(`${BASE}/session/${SID}/url`)).value;
    out.ready = await execute("return document.readyState");
    out.has_probe = await execute("return typeof window.__wk === 'object' || typeof window.__wk === 'string'");
    out.cap = await execute(`return JSON.stringify({coi: !!self.crossOriginIsolated, hc: navigator.hardwareConcurrency, sab: typeof SharedArrayBuffer, ua: navigator.userAgent})`);
    if (!/reader\/reader.html/.test(out.url || "")) { out.error = "reader page did not open"; console.log(JSON.stringify(out)); fs.writeFileSync(`/tmp/lc-${TAG}.json`, JSON.stringify(out, null, 1)); return; }
    await waitFor("voices", async () => { const v = await execute("return window.speechSynthesis ? speechSynthesis.getVoices().length : 0"); return v ? v : null; }, 45000);
    const input = await findEl("#file-input");
    await post(`${BASE}/session/${SID}/element/${input}/value`, { text: DOC });
    await waitFor("loaded", async () => /^Loaded/.test(await execute("return document.getElementById('progress').textContent")), 45000);
    out.loaded = await execute("return document.getElementById('progress').textContent");
    await execute(`const l=document.getElementById("language"); l.value=${JSON.stringify(process.env.VOICE_LANG || "en")}; l.dispatchEvent(new Event("change")); return l.value;`);
    await sleep(1200);
    out.voice = await execute(`const s=document.getElementById("voice");
      const re=new RegExp(${JSON.stringify(process.env.VOICE_RE || "^Piper LJSpeech")});
      const i=[...s.options].findIndex(o=>re.test(o.textContent.trim())); if(i<0) return "no-match:" + [...s.options].map(o=>o.textContent.trim().slice(0,28)).slice(0,10).join("|");
      s.selectedIndex=i; s.dispatchEvent(new Event("change")); return s.options[i].textContent.trim().slice(0,60);`);
    out.dl_click = await execute(`const n=document.getElementById('piper-note');
      const b=[...n.querySelectorAll('button')].filter(x=>/Download now/i.test(x.textContent))[0];
      if(!b) return 'no-button'; b.click(); return 'clicked'`);
    for (let i = 0; i < 150; i++) { await sleep(400); const nt = await execute("return (document.getElementById('piper-note')||{textContent:''}).textContent"); if (/is loaded/i.test(nt)) break; }
    out.note_after_dl = (await execute("return (document.getElementById('piper-note')||{textContent:''}).textContent.trim().slice(0,160)"));
    await execute(HOOK);
    await execute("window.__t0=performance.now(); return 1");
    await click("#play-toggle");
    let started = false;
    for (let k = 0; k < 160; k++) { await sleep(250); if ((await execute("return (window.__ev||[]).length")) > 0) { started = true; break; } }
    out.audio_started = started;
    out.first_audio_ms = await execute("var e=(window.__ev||[])[0]; return (e&&window.__t0)?Math.round(e.p-window.__t0):null");
    await sleep(6000);
    out.progress = await execute("return (document.getElementById('progress')||{textContent:''}).textContent.trim().slice(0,120)");
    out.starts = await execute("return (window.__ev||[]).length");
    out.rms = await execute("return JSON.stringify((window.__rms||[]).slice(0,6))");
    out.wk = await execute("return JSON.stringify(window.__wk||null)");
    out.pool = await execute("return JSON.stringify(window.__pool||null)");
    console.log(JSON.stringify(out));
    fs.writeFileSync(`/tmp/lc-${TAG}.json`, JSON.stringify(out, null, 1));
  } catch (e) {
    out.error = String((e && e.message) || e).slice(0, 600);
    console.log(JSON.stringify(out));
    try { fs.writeFileSync(`/tmp/lc-${TAG}.json`, JSON.stringify(out, null, 1)); } catch (x) {}
  } finally {
    try { driver.kill("SIGKILL"); } catch (e) {}
  }
})();
