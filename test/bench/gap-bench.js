"use strict";
// Lifecycle runs on the final artifact: worker ownership + playback recovery.
const { spawn, execSync } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const EXT_DIR = path.resolve(process.argv[2]);
const MODE = process.argv[3] || "stop";
const TAG = process.argv[4] || MODE;
const DOC = process.env.DOC || "/tmp/prof.txt";
const GECKODRIVER = process.env.GECKODRIVER || path.join(os.homedir(), "browsers", "geckodriver");
const FIREFOX = process.env.FIREFOX || path.join(os.homedir(), "browsers", "firefox-esr", "firefox");
const EXT_ID = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8")).browser_specific_settings.gecko.id;
const FF_UUID = "aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb";
const PORT = 9561, BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rssSample() {
  try {
    const rows = execSync("ps -eo rss=,args=", { maxBuffer: 8 << 20 }).toString().split("\n");
    let main = 0, content = 0, gd = 0, nContent = 0;
    for (const r of rows) {
      const m = r.trim().match(/^(\d+)\s+(.*)$/); if (!m) continue;
      const kb = Number(m[1]), a = m[2];
      if (a.includes("firefox")) { if (a.includes("-contentproc")) { content += kb; nContent++; } else main += kb; }
      else if (a.includes("geckodriver")) gd += kb;
    }
    return { main_mb: Math.round(main / 1024), content_mb: Math.round(content / 1024), content_procs: nContent, total_mb: Math.round((main + content) / 1024), geckodriver_mb: Math.round(gd / 1024) };
  } catch (e) { return { error: String((e && e.message) || e).slice(0, 120) }; }
}
async function req(method, url, body) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${JSON.stringify(json).slice(0,300)}`);
  return json;
}
const get = (u) => req("GET", u), post = (u, b) => req("POST", u, b || {});
let SID = null, READER_H = null;
const execute = async (script) => (await post(`${BASE}/session/${SID}/execute/sync`, { script, args: [] })).value;
async function findEl(css) { const r = await post(`${BASE}/session/${SID}/element`, { using: "css selector", value: css }); return r.value["element-6066-11e4-a52e-4f735466cecf"]; }
async function click(css) { const e = await findEl(css); await post(`${BASE}/session/${SID}/element/${e}/click`, {}); }
const jsClick = async (id) => execute(`var b=document.getElementById(${JSON.stringify(id)}); if(!b) return "missing"; b.click(); return b.disabled?"was-disabled":"clicked"`);
async function waitFor(desc, fn, ms) { const d = Date.now() + ms; let last; while (Date.now() < d) { last = await fn(); if (last) return last; await sleep(250); } throw new Error("TIMEOUT " + desc + " " + JSON.stringify(last)); }
const HOOK = `window.__ev=[];
  const o=speechSynthesis.speak.bind(speechSynthesis);
  speechSynthesis.speak=(u)=>{const p0=performance.now(); window.__ev.push({p:p0,ev:"speak",tx:(u.text||"").slice(0,40),len:(u.text||"").length});
    const chain=(n)=>{const prev=u["on"+n]; u["on"+n]=function(e){window.__ev.push({p:performance.now(),ev:n}); if(prev) return prev.call(this,e);};};
    try{ if(typeof u.addEventListener==="function"){ u.addEventListener("start",()=>window.__ev.push({p:performance.now(),ev:"start"})); u.addEventListener("end",()=>window.__ev.push({p:performance.now(),ev:"end"})); } else { chain("start"); chain("end"); } }catch(e){}
    return o(u);};
  try { var abs = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function () { try { var b = this.buffer; if (b) { var d = b.getChannelData(0), sum = 0, n = Math.min(d.length, 200000); for (var i = 0; i < n; i++) sum += d[i] * d[i]; window.__rms = window.__rms || []; window.__rms.push(Math.sqrt(sum / n)); } } catch (e) {} return abs.apply(this, arguments); }; } catch (e) {}
  return "hooked"`;
const wk = async () => execute("return JSON.stringify(window.__wk||null)");
const note = async () => execute("return (document.getElementById('piper-note')||{textContent:''}).textContent.trim().slice(0,180)");
const prog = async () => execute("return (document.getElementById('progress')||{textContent:''}).textContent.trim().slice(0,200)");
const stored = async () => {
  await execute("window.__st=null; (async()=>{ try { const d=await navigator.storage.getDirectory(); const p=await d.getDirectoryHandle('piper'); const f=await (await p.getFileHandle('en_US-ljspeech-high.onnx')).getFile(); const b=await f.arrayBuffer(); const h=await crypto.subtle.digest('SHA-256',b); window.__st={size:f.size, sha:Array.from(new Uint8Array(h)).map(x=>x.toString(16).padStart(2,'0')).join('')}; } catch(e) { window.__st={error:String((e&&e.message)||e)}; } })(); return 1");
  for (let i = 0; i < 40; i++) { await sleep(300); const s = await execute("return window.__st?JSON.stringify(window.__st):null"); if (s) return s; }
  return null;
};
const evCount = async (kind) => JSON.parse(await execute(`return JSON.stringify((window.__ev||[]).filter(function(x){return x.ev===${JSON.stringify(kind)}}).length)`));
async function hide() {
  let h = null;
  try { const r = await post(`${BASE}/session/${SID}/window/new`, { type: "tab" }); h = r.value.handle; }
  catch (e) { await execute("window.__t=window.open('about:blank','_blank'); return 1"); const hs = await get(`${BASE}/session/${SID}/window/handles`); h = hs.value[hs.value.length - 1]; }
  await post(`${BASE}/session/${SID}/window`, { handle: h });
  return h;
}
const show = async () => { await post(`${BASE}/session/${SID}/window`, { handle: READER_H }); };

(async () => {
  execSync("zip -qr /tmp/ra-pl-ext.zip manifest.json shared content popup reader icons vendor piper", { cwd: EXT_DIR });
  execSync(`rm -rf /tmp/ff-lc-prof && mkdir -p /tmp/ff-lc-prof/extensions && cp /tmp/ra-pl-ext.zip "/tmp/ff-lc-prof/extensions/${EXT_ID}.xpi"`);
  var prefs = ['user_pref("xpinstall.signatures.required", false);','user_pref("extensions.autoDisableScopes", 0);','user_pref("extensions.enabledScopes", 15);','user_pref("browser.shell.checkDefaultBrowser", false);','user_pref("app.update.disabledForTesting", true);','user_pref("browser.newtabpage.enabled", false);','user_pref("media.webspeech.synth.enabled", true);',`user_pref("extensions.webextensions.uuids", '{"${EXT_ID}":"${FF_UUID}"}');`];
  if (process.env.HCMAX) prefs.push('user_pref("dom.maxHardwareConcurrency", ' + Number(process.env.HCMAX) + ');');
  fs.writeFileSync("/tmp/ff-lc-prof/user.js", prefs.join("\n"));
  execSync("rm -f /tmp/ff-lc-prof.zip && cd /tmp/ff-lc-prof && zip -qr /tmp/ff-lc-prof.zip .");
  const profileB64 = fs.readFileSync("/tmp/ff-lc-prof.zip").toString("base64");
  const gecko = spawn(GECKODRIVER, ["-p", String(PORT)], { stdio: ["ignore", "ignore", "inherit"] });
  const readerURL = (q) => `moz-extension://${FF_UUID}/reader/reader.html${q}`;
  const out = { tag: TAG, mode: MODE };
  try {
    await waitFor("geckodriver", async () => { try { await get(`${BASE}/status`); return true; } catch (e) { return false; } }, 20000);
    const sess = await post(`${BASE}/session`, { capabilities: { alwaysMatch: { "moz:firefoxOptions": { binary: FIREFOX, profile: profileB64, args: ["-headless", readerURL("")] } } } });
    SID = sess.value.sessionId;
    READER_H = (await get(`${BASE}/session/${SID}/window`)).value;
    const ready = async () => waitFor("reader", async () => { try { const u = (await get(`${BASE}/session/${SID}/url`)).value; if (!u.includes("reader/reader.html")) return null; return (await execute("return document.readyState")) === "complete" ? u : null; } catch (e) { return null; } }, 30000);
    const loadDoc = async () => {
      const input = await findEl("#file-input");
      await post(`${BASE}/session/${SID}/element/${input}/value`, { text: DOC });
      await waitFor("loaded", async () => /^Loaded/.test(await execute("return document.getElementById('progress').textContent")), 40000);
      return execute("return document.getElementById('progress').textContent");
    };
    const pickVoice = async () => {
      await execute(`const l=document.getElementById("language"); l.value=${JSON.stringify(process.env.VOICE_LANG || "en")}; l.dispatchEvent(new Event("change")); return l.value;`);
      await sleep(1200);
      return execute(`const s=document.getElementById("voice");
        const re=new RegExp(${JSON.stringify(process.env.VOICE_RE || "^Piper LJSpeech")});
        const i=[...s.options].findIndex(o=>re.test(o.textContent.trim())); if(i<0) return "no-match:" + [...s.options].map(o=>o.textContent.trim().slice(0,28)).slice(0,10).join("|");
        s.selectedIndex=i; s.dispatchEvent(new Event("change")); return s.options[i].textContent.trim().slice(0,60);`);
    };
    const play = async (label) => {
      await execute("window.__t0=performance.now(); return 1");
      await click("#play-toggle");
      await waitFor("audio-start-" + label, async () => (await evCount("start")) > 0, 30000);
      const ms = await execute("var e=(window.__ev||[]).filter(function(x){return x.ev==='start'})[0]; return (e&&window.__t0)?Math.round(e.p-window.__t0):null");
      return ms;
    };
    // 1. one download into an empty store
    await ready();
    if (MODE === "capability") {
      out.cap = await execute(`return (function(){
        var r = {coi: !!self.crossOriginIsolated, hc: navigator.hardwareConcurrency, sab: typeof SharedArrayBuffer};
        try { var m = new WebAssembly.Memory({initial:1, maximum:1, shared:true}); r.wasm_shared = (m.buffer instanceof SharedArrayBuffer); } catch(e) { r.wasm_shared = "throw:" + String((e&&e.message)||e).slice(0,50); }
        try { var ch = new MessageChannel(); ch.port1.postMessage(new SharedArrayBuffer(1)); r.sab_transfer = true; } catch(e) { r.sab_transfer = "throw:" + String((e&&e.message)||e).slice(0,50); }
        try { r.wasm_threads = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11])); } catch(e) { r.wasm_threads = "throw"; }
        try { r.atomics_wait = typeof Atomics === "object" && typeof Atomics.wait === "function"; } catch(e) {}
        try { r.sab_bytes = (new SharedArrayBuffer(8)).byteLength; } catch(e) { r.sab_bytes = "throw"; }
        return JSON.stringify(r);
      })()`);
      out.worker = await execute(`return new Promise(function(res){
        try {
          var src = "self.onmessage=function(){var r={sab:typeof SharedArrayBuffer,coi:!!self.crossOriginIsolated};try{var m=new WebAssembly.Memory({initial:1,maximum:1,shared:true});r.wasm_shared=(m.buffer instanceof SharedArrayBuffer);}catch(e){r.wasm_shared='throw';}self.postMessage(JSON.stringify(r));};";
          var w = new Worker(URL.createObjectURL(new Blob([src], {type: "text/javascript"})));
          w.onmessage = function(e){ res(e.data); try { w.terminate(); } catch(x) {} };
          w.onerror = function(e){ res("worker-error:" + String(e.message||"").slice(0,80)); };
          w.postMessage(1);
          setTimeout(function(){ res("worker-timeout"); }, 8000);
        } catch(e) { res("worker-throw:" + String((e&&e.message)||e).slice(0,80)); }
      })`);
      out.spec = await execute("return {hc: navigator.hardwareConcurrency, coi: self.crossOriginIsolated, browser_ns: typeof browser, chrome_ns: typeof chrome, ua: navigator.userAgent}");
      console.log(JSON.stringify(out));
      fs.writeFileSync(`/tmp/lc-${TAG}.json`, JSON.stringify(out, null, 1));
      return;
    }
    await waitFor("voices", async () => { const v = await execute("return window.speechSynthesis ? speechSynthesis.getVoices().length : 0"); return v ? v : null; }, 45000);
    await loadDoc();
    out.voice = await pickVoice();
    out.dl_click = await execute(`const n=document.getElementById('piper-note');
      const b=[...n.querySelectorAll('button')].filter(x=>/Download now/i.test(x.textContent))[0];
      if(!b) return 'no-button'; b.click(); return 'clicked'`);
    for (let i = 0; i < 90; i++) { await sleep(400); if (/is loaded/i.test(await note())) break; }
    out.note_after_dl = await note();
    out.stored = await stored();
    // 2. reload for the mode
    const q = (MODE === "pool" || MODE === "stopclean" || MODE === "stall") ? ("?pmode=play&pool=" + (process.env.POOLN || "1")) : (MODE === "hidden" || MODE === "drop" || MODE === "pausehide" || MODE === "sweep" || MODE === "cycles" || MODE === "bgplay") ? "?pmode=play&pdrop=2" : "?pmode=play";
    await execute("location.href=" + JSON.stringify(readerURL(q)) + "; return 1");
    await sleep(1200); await ready(); await sleep(500);
    await execute(HOOK);
    await execute("window.__rej=[]; window.addEventListener('unhandledrejection', function(e){ window.__rej.push(String((e.reason&&e.reason.message)||e.reason)); }); return 1");
    out.load = await loadDoc();
    if (MODE === "pausehide") {
      await sleep(600);
      out.first_audio_ms = await play("ph-1");
      await sleep(900);
      out.toggle_pause = await jsClick("play-toggle");
      await sleep(500);
      out.progress_paused = await prog();
      out.ss_paused = await execute("return {paused: speechSynthesis.paused, speaking: speechSynthesis.speaking, pending: speechSynthesis.pending}");
      out.wk_paused = await wk();
      const other = await hide();
      await sleep(4000);
      await show();
      await sleep(800);
      out.wk_after_hidden_paused = await wk();
      out.vis = await execute("return JSON.stringify(window.__vis||[])");
      out.drop = await execute("return JSON.stringify(window.__drop||null)");
      out.ticks = await execute("var t=window.__ticks||[]; var v=window.__vis||[]; if(!v.length) return {n:t.length}; var h=v[0][0], b=v[1]?v[1][0]:Date.now(); return {total:t.length, duringHidden:t.filter(function(x){return x>=h&&x<=b}).length, hiddenMs:b-h};");
      out.note_after_hidden_paused = await note();
      out.progress_after_hidden_paused = await prog();
      await execute("window.__ev=[]; return 1");
      await execute("window.__resumeT=performance.now(); return 1");
      out.toggle_resume = await jsClick("play-toggle");
      let got = false;
      for (let k = 0; k < 120; k++) { await sleep(250); if ((await evCount("start")) > 0) { got = true; break; } }
      out.audio_after_release = got;
      out.first_audio_after_release_ms = await execute("var e=(window.__ev||[]).filter(function(x){return x.ev==='start'})[0]; return (e&&window.__resumeT!=null)?Math.round(e.p-window.__resumeT):null");
      await sleep(2500);
      out.progress_after_release = await prog();
      out.wk_end = await wk();
    } else if (MODE === "cycles") {
      out.cycles = [];
      for (let c = 0; c < 3; c++) {
        await execute("window.__ev=[]; window.__stg=[]; window.__errs=[]; return 1");
        await click("#play-toggle");
        for (let k = 0; k < 80; k++) { await sleep(250); if ((await evCount("start")) > 0) break; }
        const playAudio = await execute("var e=(window.__ev||[]).filter(function(x){return x.ev==='start'})[0]; return e?Math.round(e.p):null");
        await sleep(800);
        await jsClick("play-toggle");
        await sleep(400);
        const other = await hide();
        await sleep(3500);
        await show();
        await sleep(600);
        const wkh = await wk();
        await execute("window.__ev=[]; window.__stg=[]; return 1");
        const tClick = await execute("return Math.round(performance.now())");
        await jsClick("play-toggle");
        for (let k = 0; k < 120; k++) { await sleep(250); if ((await evCount("start")) > 0) break; }
        const stg = await execute("return JSON.stringify(window.__stg||[])");
        const st = await execute("var e=(window.__ev||[]).filter(function(x){return x.ev==='start'})[0]; return e?Math.round(e.p):null");
        await sleep(1500);
        const progA = await prog();
        const errs = await execute("return JSON.stringify(window.__errs||[])");
        out.cycles.push({ rej: await execute("return JSON.stringify(window.__rej||[])"), cycle: c + 1, first_play_audio_ms: playAudio, wk_after_hide: wkh, resume_click_t: tClick, resume_first_start_ms: st, resume_ms: (st != null && tClick != null) ? Math.round(st - tClick) : null, stages: JSON.parse(stg), progress_after: progA, errors: errs });
        await jsClick("stop");
        await sleep(800);
      }
    } else if (MODE === "skip" || MODE === "tabsw" || MODE === "bgplay" || MODE === "stopq") {
      await sleep(600);
      await execute("window.__ev=[]; window.__errs=[]; window.__rms=[]; return 1");
      const evs = async () => JSON.parse(await execute("return JSON.stringify((window.__ev||[]).map(function(x){return {ev:x.ev,p:Math.round(x.p),tx:(x.tx||'').slice(0,28)}}))"));
      const startsN = () => evCount("start");
      const waitStarts = async (n, ms) => { const d = Date.now() + ms; while (Date.now() < d) { if ((await startsN()) >= n) return true; await sleep(200); } return false; };
      const alive = async () => { const w = JSON.parse((await wk()) || "{}"); return { created: w.created, killed: w.killed, alive: (w.created || 0) - (w.killed || 0) }; };
      out.t0 = await execute("return Math.round(performance.now())");
      await click("#play-toggle");
      out.first_start = await waitStarts(2, 45000);
      out.prog_playing = await prog();
      out.wk_playing = await alive();
      if (MODE === "skip") {
        out.steps = [];
        for (let i = 0; i < 3; i++) { out.steps.push({ click: await jsClick("next"), prog: await prog() }); await sleep(150); }
        out.prog_after_skips = await prog();
        const before = await startsN();
        out.audio_after_skips = await waitStarts(before + 1, 40000);
        await sleep(1500);
        out.prog_landed = await prog();
        out.steps2 = [{ click: await jsClick("prev"), prog: await prog() }];
        const b2 = await startsN();
        out.audio_after_prev = await waitStarts(b2 + 1, 40000);
        await sleep(1500);
        out.prog_after_prev = await prog();
        out.pick = await execute("var t=document.getElementById('text-view'); if(!t) return 'no-text-view'; var k=[...t.querySelectorAll('span,p,div')].filter(function(x){return (x.textContent||'').trim().length>20 && x.children.length===0}); if(k.length<9) return 'few:'+k.length; k[8].click(); return 'clicked:'+(k[8].textContent||'').trim().slice(0,30)");
        await sleep(300);
        const b3 = await startsN();
        out.audio_after_pick = await waitStarts(b3 + 1, 40000);
        await sleep(1500);
        out.prog_after_pick = await prog();
        out.wk_before_stop = await alive();
      } else if (MODE === "tabsw") {
        out.switches = 10;
        for (let i = 0; i < 10; i++) { await hide(); await sleep(350); await show(); await sleep(350); }
        out.prog_after_switches = await prog();
        out.wk_after_switches = await alive();
        out.vis_n = await execute("return (window.__vis||[]).length");
        const b = await startsN();
        out.audio_after_switches = await waitStarts(b + 3, 60000);
        out.prog_after_more = await prog();
        out.wk_before_stop = await alive();
      } else if (MODE === "bgplay") {
        out.cycles = [];
        for (let c = 0; c < 3; c++) {
          const wk0 = await alive(); const s0 = await startsN(); const p0 = await prog();
          await hide(); await sleep(6000);
          const wkh = await alive(); const sh = await startsN();
          await show(); await sleep(1500);
          const wka = await alive();
          const got = await waitStarts(sh + 1, 40000);
          out.cycles.push({ cycle: c + 1, prog_before: p0, wk_before: wk0, starts_before: s0, wk_hidden: wkh, starts_while_hidden: sh, wk_after_show: wka, audio_continues: got, prog_after: await prog() });
        }
        out.wk_before_stop = await alive();
      } else {
        await waitFor("long-sentence-speak", async () => (await evs()).some((e) => e.ev === "speak" && /^This sentence is deli/.test(e.tx)), 60000);
        await sleep(700);
        out.prog_at_stop = await prog();
        out.starts_at_stop = await startsN();
        out.debug_at_stop = await execute("var d=window.__shimDbg||(window.ReadAloudPiper&&window.ReadAloudPiper.__dbg)||null; return d?JSON.stringify({w:d.waiting&&d.waiting().length,r:d.running&&d.running(),c:d.cacheKeys&&d.cacheKeys().length}):'no-dbg'");
        out.wk_before_stop = await alive();
      }
      if (MODE === "stopq" || MODE === "skip" || MODE === "tabsw" || MODE === "bgplay") {
        const rmsB = Number(await execute("return (window.__rms||[]).length"));
        const sB = await startsN();
        out.stop_click = await jsClick("stop");
        await sleep(2500);
        out.starts_after_stop = (await startsN()) - sB;
        out.rms_after_stop = Number(await execute("return (window.__rms||[]).length")) - rmsB;
        out.prog_after_stop = await prog();
        out.wk_after_stop = await alive();
        await sleep(3000);
        out.wk_settled = await alive();
        out.rss_settled = rssSample();
        if (MODE === "stopq") {
          out.rejections = await execute("return JSON.stringify(window.__rej||[])");
          const b = await startsN();
          await click("#play-toggle");
          out.audio_after_replay = await waitStarts(b + 1, 45000);
          await sleep(1000);
          out.prog_after_replay = await prog();
          out.wk_after_replay = await alive();
        }
      }
      out.events = JSON.stringify((await evs()).filter((e) => e.ev !== "end"));
      out.rej = await execute("return JSON.stringify(window.__rej||[])");
      out.spec = await execute("return {hc: navigator.hardwareConcurrency, browser_ns: typeof browser, ua: navigator.userAgent}");
    } else if (MODE === "pool") {
      await sleep(600);
      await execute("window.__ev=[]; window.__errs=[]; window.__rms=[]; return 1");
      out.rss_before = rssSample();
      out.click_t = await execute("return Math.round(performance.now())");
      const t0 = Date.now();
      await click("#play-toggle");
      let done = false, peak = out.rss_before;
      for (let k = 0; k < 480; k++) {
        await sleep(250);
        if (k % 4 === 0) { const smp = rssSample(); if ((smp.total_mb || 0) > (peak.total_mb || 0)) peak = smp; }
        const p = await prog();
        if (/— idle/.test(p)) { done = true; break; }
      }
      out.wall_ms = Date.now() - t0;
      out.rss_peak = peak;
      out.finished = done;
      out.final_progress = await prog();
      await sleep(3000);
      out.rss_settled = rssSample();
      out.pool = await execute("return JSON.stringify(window.__pool||null)");
      out.wk = await wk();
      out.events = await execute("return JSON.stringify((window.__ev||[]).map(function(x){return {ev:x.ev,p:Math.round(x.p),tx:(x.tx||'').slice(0,30)}}))");
      out.note = await note();
      out.spec = await execute("return {hc: navigator.hardwareConcurrency, coi: self.crossOriginIsolated, browser_ns: typeof browser, chrome_ns: typeof chrome, ua: navigator.userAgent}");
      out.rms = await execute("return JSON.stringify(window.__rms||[])");
    } else if (MODE === "stopclean") {
      await sleep(600);
      await execute("window.__ev=[]; window.__errs=[]; window.__rms=[]; return 1");
      out.rss_before = rssSample();
      await click("#play-toggle");
      await waitFor("first-start", async () => (await evCount("start")) > 0, 40000);
      let before = 0;
      for (let k = 0; k < 250; k++) { await sleep(200); before = await evCount("start"); if (before >= 2) break; }
      out.starts_before_stop = before;
      out.progress_before_stop = await prog();
      out.rms_before_stop = Number(await execute("return (window.__rms||[]).length"));
      out.wk_before_stop = await wk();
      out.stop_click = await jsClick("stop");
      const tStop = Date.now();
      await sleep(2500);
      out.rms_after_stop = Number(await execute("return (window.__rms||[]).length"));
      out.starts_after_stop = await evCount("start");
      out.ends_after_stop = await evCount("end");
      out.progress_after_stop = await prog();
      out.wk_after_stop = await wk();
      out.rss_after_stop = rssSample();
      await sleep(3000);
      out.wk_settled = await wk();
      out.rss_settled = rssSample();
      out.stop_elapsed_ms = Date.now() - tStop;
      out.spec = await execute("return {hc: navigator.hardwareConcurrency, coi: self.crossOriginIsolated, browser_ns: typeof browser, chrome_ns: typeof chrome, ua: navigator.userAgent}");
    } else if (MODE === "stall") {
      await sleep(600);
      await execute("window.__ev=[]; window.__errs=[]; window.__rms=[]; window.__wkmsg=[]; window.__dec=[]; window.__long=[]; return 1");
      out.rss_before = rssSample();
      out.click_t = await execute("return Math.round(performance.now())");
      const t0 = Date.now();
      await click("#play-toggle");
      let done = false, peak = out.rss_before;
      for (let k = 0; k < 480; k++) {
        await sleep(250);
        if (k % 4 === 0) { const smp = rssSample(); if ((smp.total_mb || 0) > (peak.total_mb || 0)) peak = smp; }
        if (/— idle/.test(await prog())) { done = true; break; } }
      out.wall_ms = Date.now() - t0;
      out.rss_peak = peak;
      await sleep(3000);
      out.rss_settled = rssSample();
      out.finished = done;
      out.final_progress = await prog();
      out.pool = await execute("return JSON.stringify(window.__pool||null)");
      out.wk = await wk();
      out.events = await execute("return JSON.stringify((window.__ev||[]).map(function(x){return {ev:x.ev,p:Math.round(x.p),len:x.len,tx:(x.tx||'').slice(0,32)}}))");
      out.wkmsg = await execute("return JSON.stringify(window.__wkmsg||[])");
      out.decode = await execute("return JSON.stringify(window.__dec||[])");
      out.long = await execute("return JSON.stringify(window.__long||[])");
      out.rms = await execute("return JSON.stringify(window.__rms||[])");
      out.spec = await execute("return {hc: navigator.hardwareConcurrency, coi: self.crossOriginIsolated, browser_ns: typeof browser, chrome_ns: typeof chrome, ua: navigator.userAgent}");
    } else if (MODE === "capability") {
      await sleep(500);
      out.cap = await execute(`return (function(){
        var r = {coi: !!self.crossOriginIsolated, hc: navigator.hardwareConcurrency, sab: typeof SharedArrayBuffer};
        try { var m = new WebAssembly.Memory({initial:1, maximum:1, shared:true}); r.wasm_shared = (m.buffer instanceof SharedArrayBuffer); } catch(e) { r.wasm_shared = "throw:" + String((e&&e.message)||e).slice(0,50); }
        try { var ch = new MessageChannel(); ch.port1.postMessage(new SharedArrayBuffer(1)); r.sab_transfer = true; } catch(e) { r.sab_transfer = "throw:" + String((e&&e.message)||e).slice(0,50); }
        try { r.wasm_threads = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11])); } catch(e) { r.wasm_threads = "throw"; }
        try { r.atomics_wait = typeof Atomics === "object" && typeof Atomics.wait === "function"; } catch(e) {}
        try { r.sab_bytes = (new SharedArrayBuffer(8)).byteLength; } catch(e) { r.sab_bytes = "throw"; }
        return JSON.stringify(r);
      })()`);
      out.worker = await execute(`return new Promise(function(res){
        try {
          var src = "self.onmessage=function(){var r={sab:typeof SharedArrayBuffer,coi:!!self.crossOriginIsolated};try{var m=new WebAssembly.Memory({initial:1,maximum:1,shared:true});r.wasm_shared=(m.buffer instanceof SharedArrayBuffer);}catch(e){r.wasm_shared='throw';}self.postMessage(JSON.stringify(r));};";
          var w = new Worker(URL.createObjectURL(new Blob([src], {type: "text/javascript"})));
          w.onmessage = function(e){ res(e.data); try { w.terminate(); } catch(x) {} };
          w.onerror = function(e){ res("worker-error:" + String(e.message||"").slice(0,80)); };
          w.postMessage(1);
          setTimeout(function(){ res("worker-timeout"); }, 8000);
        } catch(e) { res("worker-throw:" + String((e&&e.message)||e).slice(0,80)); }
      })`);
      out.spec = await execute("return {hc: navigator.hardwareConcurrency, coi: self.crossOriginIsolated, browser_ns: typeof browser, chrome_ns: typeof chrome, ua: navigator.userAgent}");
    } else if (MODE === "sweep") {
      const delays = (process.env.DELAYS || "120,250,400").split(",").map(Number);
      out.attempts = [];
      for (const d of delays) {
        await execute("window.__ev=[]; window.__errs=[]; return 1");
        await click("#play-toggle");
        await sleep(d);
        const pc = await jsClick("play-toggle");
        await sleep(400);
        const progPaused = await prog();
        const other = await hide();
        await sleep(3500);
        await show();
        await sleep(700);
        const wkh = await wk();
        const noteH = await note();
        await execute("window.__ev=[]; return 1");
        await jsClick("play-toggle");
        let got = false, ms = null;
        for (let k = 0; k < 80; k++) { await sleep(250); if ((await evCount("start")) > 0) { got = true; break; } }
        ms = await execute("var e=(window.__ev||[]).filter(function(x){return x.ev==='start'})[0]; return e?Math.round(e.p):null");
        await sleep(1200);
        const progAfter = await prog();
        const errs = await execute("return JSON.stringify(window.__errs||[])");
        out.attempts.push({ delay: d, pause_click: pc, progress_paused: progPaused, wk_hidden: wkh, note_hidden: noteH, audio_after_release: got, start_p_ms: ms, progress_after: progAfter, errors: errs });
        await jsClick("stop");
        await sleep(700);
      }
    }
    out.errors = await execute("return JSON.stringify(window.__errs||[])");
    console.log(JSON.stringify(out));
    fs.writeFileSync(`/tmp/lc-${TAG}.json`, JSON.stringify(out, null, 1));
  } finally {
    try { if (SID) await req("DELETE", `${BASE}/session/${SID}`); } catch (e) {}
    gecko.kill();
  }
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
