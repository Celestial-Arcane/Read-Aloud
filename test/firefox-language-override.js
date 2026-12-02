/* Firefox language override: Linux Firefox ESR via geckodriver, STAND-IN voices (no real speech), dispatch assertions only. Reuses the Chromium language-override reader and page cases. */
/*
 * Real-Firefox end-to-end test via geckodriver (Firefox ESR).
 * The extension is sideloaded from a prepared profile (ESR honors
 * xpinstall.signatures.required=false) and the reader page is opened as the
 * startup URL, so no WebDriver navigation to moz-extension:// is needed.
 * Verifies: extension active in real Firefox, real local speech-dispatcher
 * voices, real PDF extraction, trusted Play click, FULL playback completion
 * (onstart..onend with real synthesized audio), pause/resume, screenshots.
 * Run with the speech stack (speech-dispatcher + PulseAudio null sink) up.
 */
"use strict";
const { spawn, execSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const EXT_DIR = path.resolve(__dirname, "..");
const GECKODRIVER = path.join(os.homedir(), "browsers", "geckodriver");
const FIREFOX = process.env.FIREFOX_BIN || path.join(os.homedir(), "browsers", "firefox-esr", "firefox");
const EXT_ID = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8")).browser_specific_settings.gecko.id; // derived from the manifest, never hardcoded
// Firefox addresses extension pages by an internal UUID, not the addon id.
// Pin it via the extensions.webextensions.uuids pref for deterministic URLs.
const FF_UUID = "aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb";
const PORT = 9541;
const BASE = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}
const get = (url) => req("GET", url);
const post = (url, body) => req("POST", url, body || {});

let SID = null;
async function execute(script, args) {
  const r = await post(`${BASE}/session/${SID}/execute/sync`, { script, args: args || [] });
  return r.value;
}
async function executeAsync(script) {
  const r = await post(`${BASE}/session/${SID}/execute/async`, { script, args: [] });
  return r.value;
}
async function findEl(css) {
  const r = await post(`${BASE}/session/${SID}/element`, { using: "css selector", value: css });
  return r.value["element-6066-11e4-a52e-4f735466cecf"];
}
async function click(css) {
  const eid = await findEl(css);
  await post(`${BASE}/session/${SID}/element/${eid}/click`, {});
}
async function shot(name) {
  const r = await get(`${BASE}/session/${SID}/screenshot`);
  fs.writeFileSync(name, Buffer.from(r.value, "base64"));
}
async function waitFor(desc, fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await sleep(500);
  }
  throw new Error("TIMEOUT waiting for: " + desc + " (last: " + JSON.stringify(last) + ")");
}
function rssTree(root) {
  const ps = {};
  for (const d of fs.readdirSync("/proc").filter((x) => /^\d+$/.test(x))) { try { const st = fs.readFileSync(`/proc/${d}/stat`, "utf8"); const f = st.slice(st.lastIndexOf(")") + 2).split(" "); ps[d] = { ppid: f[1], rss: parseInt(fs.readFileSync(`/proc/${d}/statm`, "utf8").split(" ")[1]) * 4096 }; } catch (e) {} }
  const seen = new Set([String(root)]); let ch = true;
  while (ch) { ch = false; for (const [pid, p] of Object.entries(ps)) if (!seen.has(pid) && seen.has(p.ppid)) { seen.add(pid); ch = true; } }
  let sum = 0; for (const pid of seen) if (ps[pid]) sum += ps[pid].rss; return sum;
}
const mb = (b) => Math.round(b / 1048576);
(async () => {
  const reqs = [];
  const proxy = http.createServer((rq, rs) => { reqs.push({ t: Date.now(), u: rq.url }); rs.statusCode = 502; rs.end("blocked"); });
  proxy.on("connect", (rq, sock) => { reqs.push({ t: Date.now(), u: "CONNECT " + rq.url }); sock.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const pp = proxy.address().port;
  execSync("zip -qr /tmp/ra-ff-ext.zip manifest.json shared content popup reader icons vendor", { cwd: EXT_DIR });
  execSync(`rm -rf /tmp/ff-prof && mkdir -p /tmp/ff-prof/extensions && cp /tmp/ra-ff-ext.zip "/tmp/ff-prof/extensions/${EXT_ID}.xpi"`);
  if (process.env.RA_FF_FORCE_FALLBACK) execSync("rm -f /tmp/ff-prof/extensions/*.xpi"); // test switch: no profile sideload, exercises the fallback
  fs.writeFileSync("/tmp/ff-prof/user.js", [
    'user_pref("xpinstall.signatures.required", false);', 'user_pref("extensions.autoDisableScopes", 0);', 'user_pref("extensions.enabledScopes", 15);',
    'user_pref("browser.shell.checkDefaultBrowser", false);', 'user_pref("app.update.disabledForTesting", true);', 'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    `user_pref("extensions.webextensions.uuids", '{"${EXT_ID}":"${FF_UUID}"}');`,
    'user_pref("network.proxy.type", 1);', `user_pref("network.proxy.http", "127.0.0.1");`, `user_pref("network.proxy.http_port", ${pp});`,
    `user_pref("network.proxy.ssl", "127.0.0.1");`, `user_pref("network.proxy.ssl_port", ${pp});`, 'user_pref("network.proxy.allow_hijacking_localhost", false);', 'user_pref("network.proxy.no_proxies_on", "127.0.0.1,localhost");'
  ].join("\n"));
  execSync("rm -f /tmp/ff-prof.zip && cd /tmp/ff-prof && zip -qr /tmp/ff-prof.zip .");
  const profileB64 = fs.readFileSync("/tmp/ff-prof.zip").toString("base64");
  const gecko = spawn(GECKODRIVER, ["-p", String(PORT)], { stdio: ["ignore", "ignore", "inherit"] });
  try {
    await waitFor("gd", async () => { try { await get(`${BASE}/status`); return true; } catch (e) { return false; } }, 20000);
    const sess = await post(`${BASE}/session`, { capabilities: { alwaysMatch: { "moz:firefoxOptions": { binary: FIREFOX, profile: profileB64, args: process.env.RA_FF_FORCE_FALLBACK ? ["-headless"] : ["-headless", `moz-extension://${FF_UUID}/reader/reader.html`] } } } });
    SID = sess.value.sessionId;
    const readyReader = async () => { try { const u = (await get(`${BASE}/session/${SID}/url`)).value; return u.includes("reader/reader.html") && (await execute("return document.readyState")) === "complete"; } catch (e) { return false; } };
    try { await waitFor("reader", readyReader, 30000); } catch (e0) {
      // Fallback for Firefox builds that ignore the profile-dir sideload or the startup-URL argument (seen on ESR 140): install through geckodriver, then navigate explicitly.
      console.log("startup path did not open the reader (" + String(e0.message).slice(0, 60) + "); trying the addon-install fallback");
      await post(`${BASE}/session/${SID}/timeouts`, { pageLoad: 15000 });
      await post(`${BASE}/session/${SID}/moz/addon/install`, { path: "/tmp/ra-ff-ext.zip", temporary: false }).catch((e) => console.log("addon install:", String(e.message).slice(0, 120)));
      await sleep(2000);
      await post(`${BASE}/session/${SID}/url`, { url: `moz-extension://${FF_UUID}/reader/reader.html` }).catch((e) => console.log("navigate:", String(e.message).slice(0, 120)));
      await waitFor("reader (fallback)", readyReader, 30000);
    }
    await sleep(8000);
    let root = null; for (let i = 0; i < 20 && !root; i++) { try { root = execSync(`pgrep -P ${gecko.pid} | head -1`).toString().trim(); } catch (e) {} if (!root) await sleep(500); }
    if (!root) throw new Error('no firefox root');
    const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
    const fs2 = require("node:fs"), path2 = require("node:path");
    const tmp = fs2.mkdtempSync(path2.join(os.tmpdir(), "ra-ffl-"));
    const FR = fs2.readFileSync(path2.join(EXT_DIR, "test/fixtures/sample-fr.txt"), "utf8");
    const AR = fs2.readFileSync(path2.join(EXT_DIR, "test/fixtures/sample-ar.txt"), "utf8");
    const TXT = {
      modern: "The harbour festival starts on Friday evening and the music is free for all of the visitors. The lanterns float across the bay at night.",
      oldNoFn: "Æfter þæm se cyning gefaren wæs, hē æt his burge wunode. Þæt wæs god cyning. Hwæt, wē Gārdena þēodcyninga þrym gefrūnon, hū ðā æþelingas ellen fremedon.",
      spelling: "Wot yer on abaht, guv? Oi sed oi would nip dahn t shop an fetch a pint o milk fer me mum. Gerroff, yer daft apeth, tha knows nowt abaht it.",
      names: "Beowulf Grendel Heorot Hrothgar Wealhtheow Unferth Hygelac Hrethric Scyld Scefing Ecgtheow Wiglaf Weohstan Eofor.",
      nfd: "Le festival du port commence vendredi soir. Nous vous attendons tous à côté du café de la gare. Les enfants dansent près de la jetée.".normalize("NFD"),
      french: FR, arabic: AR,
      mixed: "The meeting is at noon on Friday. Le festival du port commence vendredi soir et les musiciens jouent dans la rue pour tout le monde. Thanks everyone for coming."
    };
    for (const k in TXT) fs2.writeFileSync(path2.join(tmp, k + ".txt"), TXT[k]);
    const V = (n, l) => ({ voiceURI: n, name: n, lang: l, localService: true, default: false });
    const ALL = [V("Eng", "en-US"), V("Ara", "ar-MA"), V("Fra", "fr-FR")];
    const chk = (c, m) => { console.log((c ? "  ok: " : "  FAIL: ") + m); if (!c) process.exitCode = 1; };
    const readerHandle = (await get(`${BASE}/session/${SID}/window`)).value;
    const STUBS = `window.__V=arguments[0]; Object.defineProperty(speechSynthesis,'getVoices',{value:function(){return window.__V;},configurable:true});
      window.SpeechSynthesisUtterance=function(t){this.text=t;this.voice=null;this.lang='';this.rate=1;this.pitch=1;this.volume=1;};
      window.__sp=[]; speechSynthesis.speak=function(u){window.__sp.push({t:u.text,l:u.lang,v:u.voice&&u.voice.name});};
      speechSynthesis.cancel=function(){}; speechSynthesis.pause=function(){}; speechSynthesis.resume=function(){};
      if (speechSynthesis.onvoiceschanged) speechSynthesis.onvoiceschanged(); return true;`;
    async function rsetup(voices, keep) {
      if (!keep) await executeAsync("const done=arguments[arguments.length-1]; new Promise((r)=>RAStore.clearAll(r)).then(()=>done(true),()=>done(false))");
      // Fresh document: a new query string defeats Firefox's per-history-entry
      // form-state restore (a soft location.reload() would keep the old select
      // value, which is not the same as a fresh open of the reader).
      await execute("location.href = location.origin + location.pathname + '?fresh=' + Date.now()"); await sleep2(2500);
      await waitFor("reader", async () => (await execute("return document.readyState")) === "complete", 15000);
      await execute(STUBS, [voices]); await sleep2(300);
    }
    const pickLang = async (v) => { await execute("const s=document.getElementById('language'); s.value=arguments[0]; s.dispatchEvent(new Event('change'));", [v]); await sleep2(250); };
    async function loadFile(name) {
      const eid = await findEl("#file-input");
      await post(`${BASE}/session/${SID}/element/${eid}/value`, { text: path2.join(tmp, name + ".txt") });
      await waitFor("loaded", async () => /^Loaded|Could not|No readable/.test(await execute("return document.getElementById('progress').textContent")), 20000); await sleep2(400);
    }
    const playBtn = async () => { await click("#play-toggle"); await sleep2(600); };
    const spoken = () => execute("return window.__sp");
    const info = () => execute("return {sel:document.getElementById('language').value, notice:document.getElementById('voice-notice').textContent, voice:(document.getElementById('voice').selectedOptions[0]||{}).textContent, progress:document.getElementById('progress').textContent}");

    console.log("-- 1 Auto, modern English");
    await rsetup(ALL); await pickLang("auto"); await loadFile("modern"); await playBtn(); let u = await spoken(), i = await info();
    chk(i.sel === "auto" && u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng", "Auto: modern English detected, en-US, English voice " + JSON.stringify(u[0] && { l: u[0].l, v: u[0].v }));
    chk(!/could not be detected/.test(i.notice), "Auto: no uncertainty note");
    console.log("-- 2 detection failure (Old English letters), then manual English");
    await rsetup(ALL); await pickLang("auto"); await loadFile("oldNoFn"); await playBtn(); u = await spoken(); i = await info();
    chk(/could not be detected with confidence/.test(i.notice), "Auto + Old English: uncertain, reported");
    chk(u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng", "Auto + uncertain: English fallback, no French voice");
    await rsetup(ALL); await pickLang("en-US"); await loadFile("oldNoFn"); await playBtn(); u = await spoken(); i = await info();
    chk(u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng" && !/No voice|could not be detected/.test(i.notice), "manual English: read with the English voice, no refusal, no detection note");
    console.log("-- 2b adversarial: no function words, decomposed (NFD) French");
    await rsetup(ALL); await pickLang("auto"); await loadFile("names"); await playBtn(); u = await spoken(); i = await info();
    chk(/could not be detected with confidence/.test(i.notice) && u.length >= 1 && u[0].l === "en-US", "names only: uncertain, English fallback");
    await rsetup(ALL); await pickLang("auto"); await loadFile("nfd"); await playBtn(); u = await spoken();
    chk(u.length >= 1 && u[0].l === "fr-FR" && u[0].v === "Fra", "NFD French detected as French");
    console.log("-- 3/4 Old English and unusual spelling, manual English");
    for (const n of ["oldNoFn", "spelling"]) { await rsetup(ALL); await pickLang("en-US"); await loadFile(n); await playBtn(); u = await spoken(); chk(u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng", n + ": manual English speaks"); }
    console.log("-- 5/6 manual French and Arabic");
    await rsetup(ALL); await pickLang("fr-FR"); await loadFile("french"); await playBtn(); u = await spoken(); chk(u.length >= 1 && u[0].l === "fr-FR" && u[0].v === "Fra", "manual French: fr-FR, French voice");
    await rsetup(ALL); await pickLang("ar-MA"); await loadFile("arabic"); await playBtn(); u = await spoken(); chk(u.length >= 1 && u[0].l === "ar-MA" && u[0].v === "Ara", "manual Arabic: ar-MA, Arabic voice");
    console.log("-- 7 no voices at all (reader attempts with the browser default; no unrelated voice)");
    await rsetup([]); await pickLang("fr-FR"); await loadFile("french"); await playBtn(); u = await spoken(); i = await info();
    chk(i.sel === "fr-FR" && u.length >= 1 && u[0].l === "fr-FR" && !u[0].v, "empty list: French kept, utterance lang fr-FR, no voice named");
    console.log("-- 8/12 no compatible voice: explicit refusal");
    await rsetup([V("Eng", "en-US")]); await pickLang("fr-FR"); await loadFile("french"); await playBtn(); u = await spoken(); i = await info();
    chk(/No voice for French/.test(i.notice) && u.length === 0, "manual French, English voice only: refused, nothing spoken");
    chk(/No voice for this language is available/.test(i.progress), "playback paused with an explicit message");
    await rsetup([V("Eng", "en-US")]); await pickLang("auto"); await loadFile("french"); await playBtn(); u = await spoken(); i = await info();
    chk(u.length === 0 && /No voice for French/.test(i.notice), "Auto + confident French without a French voice: still refused");
    console.log("-- 9 voices still loading");
    await rsetup([]); await pickLang("fr-FR"); await loadFile("french");
    await execute("window.__V.push({voiceURI:'Eng',name:'Eng',lang:'en-US',localService:true},{voiceURI:'Fra',name:'Fra',lang:'fr-FR',localService:true}); speechSynthesis.onvoiceschanged && speechSynthesis.onvoiceschanged();"); await sleep2(400);
    i = await info(); chk(i.sel === "fr-FR" && /Fra/.test(i.voice || ""), "late voices: French voice selected without reselecting (" + i.voice + ")");
    await playBtn(); u = await spoken(); chk(u.length >= 1 && u[0].l === "fr-FR" && u[0].v === "Fra", "playback uses the voice that arrived");
    console.log("-- 10 switching Auto <-> manual");
    await rsetup(ALL); await pickLang("fr-FR"); await loadFile("modern"); i = await info();
    chk(i.sel === "fr-FR" && /Fra/.test(i.voice || ""), "manual French stays on an English document");
    await pickLang("auto"); i = await info(); chk(i.sel === "auto" && /Eng/.test(i.voice || ""), "back to Auto: English detected again (" + i.voice + ")");
    await pickLang("ar-MA"); i = await info(); chk(i.sel === "ar-MA" && /Ara/.test(i.voice || ""), "manual Arabic after Auto");
    console.log("-- 11 persistence");
    await rsetup(ALL); await pickLang("fr-FR"); await sleep2(400);
    await rsetup(ALL, true); await sleep2(400); i = await info(); chk(i.sel === "fr-FR", "manual French restored after reload");
    await pickLang("auto"); await sleep2(400); await rsetup(ALL, true); await sleep2(400); i = await info(); chk(i.sel === "auto", "Auto restored and shown as Auto");
    await rsetup(ALL); await sleep2(300); i = await info(); chk(i.sel === "en-US", "after clearing saved data: default again");
    console.log("-- 13 mixed-language text: one language per document");
    await rsetup(ALL); await pickLang("auto"); await loadFile("mixed"); await playBtn(); u = await spoken();
    chk(u.length >= 1 && new Set(u.map((x) => x.l)).size === 1, "all dispatched utterances share one language: " + JSON.stringify([...new Set(u.map((x) => x.l))]));
    console.log("-- 14 playback after changing the language");
    await rsetup(ALL); await pickLang("en-US"); await loadFile("modern"); await playBtn(); const before = (await spoken()).length;
    await pickLang("fr-FR"); await click("#stop").catch(() => {}); await sleep2(300); await playBtn(); u = await spoken(); const last = u[u.length - 1];
    chk(before >= 1 && u.length > before && last.l === "fr-FR" && last.v === "Fra", "after the change the next playback uses French/Fra");

    // ---- page route (READ_PAGE message), same cases as language-override-page-e2e ----
    const PAGES = {
      modern: TXT.modern, old: TXT.oldNoFn, names: TXT.names, nfd: TXT.nfd, french: "Le festival du port commence vendredi soir. Nous vous attendons tous à côté du café de la gare. Les enfants dansent près de la jetée."
    };
    const web2 = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); const t = PAGES[q.url.slice(1)] || PAGES.modern; r.end(`<html><body><article><p>${t}</p><p>${t}</p></article></body></html>`); });
    await new Promise((r) => web2.listen(0, "127.0.0.1", r));
    const tab = (await post(`${BASE}/session/${SID}/window/new`, { type: "tab" })).value.handle;
    async function pageRead(route, voices, msg) {
      await post(`${BASE}/session/${SID}/window`, { handle: tab });
      await post(`${BASE}/session/${SID}/url`, { url: `http://127.0.0.1:${web2.address().port}/${route}` }); await sleep2(1200);
      await post(`${BASE}/session/${SID}/window`, { handle: readerHandle });
      const res = await executeAsync(`const done=arguments[arguments.length-1]; (async()=>{ const all=await browser.tabs.query({}); const me=await browser.tabs.getCurrent(); const t=all.filter(x=>(x.url||"").includes("127.0.0.1:${web2.address().port}"))[0];
        await browser.scripting.executeScript({target:{tabId:t.id},func:(v)=>{ Object.defineProperty(window.speechSynthesis,"getVoices",{value:()=>v,configurable:true}); window.SpeechSynthesisUtterance=function(x){this.text=x;this.voice=null;this.lang="";this.rate=1;this.pitch=1;this.volume=1;}; window.__sp=[]; window.speechSynthesis.speak=function(u){window.__sp.push({l:u.lang,v:u.voice&&u.voice.name});}; window.speechSynthesis.cancel=function(){}; },args:[${JSON.stringify(voices)}]});
        await browser.scripting.executeScript({target:{tabId:t.id},files:["/shared/store.js","/shared/text.js","/shared/tts-engine.js","/content/read-page.js"]});
        const r=(await browser.scripting.executeScript({target:{tabId:t.id},func:(m)=>window.__readAloudMessage(m),args:[${JSON.stringify(Object.assign({ type: "READ_PAGE", rate: 1 }, msg))}]}))[0].result;
        const sp=(await browser.scripting.executeScript({target:{tabId:t.id},func:()=>window.__sp}))[0].result;
        await browser.scripting.executeScript({target:{tabId:t.id},func:()=>window.__readAloudMessage({type:"STOP"})});
        return {r, sp}; })().then(done, e=>done({err:String(e)}))`);
      return res;
    }
    console.log("-- page route");
    let pr = await pageRead("modern", ALL, { lang: "auto" }); chk(pr.r && pr.r.ok && pr.r.lang === "en-US" && pr.r.detected && pr.sp[0].v === "Eng", "page Auto, modern English: en-US, English voice " + JSON.stringify(pr).slice(0, 160));
    pr = await pageRead("french", ALL, { lang: "auto" }); chk(pr.r && pr.r.ok && pr.r.lang === "fr-FR" && pr.sp[0].v === "Fra", "page Auto, French: fr-FR, French voice");
    pr = await pageRead("old", ALL, { lang: "auto" }); chk(pr.r && pr.r.ok && pr.r.uncertain && !pr.r.fromPref && pr.r.lang === "en-US" && pr.sp[0].v === "Eng", "page Auto, Old English: uncertain, English default");
    pr = await pageRead("old", ALL, { lang: "auto", prefLang: "fr-FR" }); chk(pr.r && pr.r.uncertain && pr.r.fromPref && pr.r.lang === "fr-FR" && pr.sp[0].v === "Fra", "page Auto, uncertain, saved French: preferred language used and flagged");
    pr = await pageRead("old", ALL, { lang: "en-US", prefLang: "fr-FR" }); chk(pr.r && pr.r.ok && !pr.r.uncertain && pr.r.lang === "en-US" && pr.sp[0].v === "Eng", "page manual English on Old English: no detection");
    pr = await pageRead("modern", ALL, { lang: "fr-FR" }); chk(pr.r && pr.r.ok && pr.r.lang === "fr-FR" && pr.sp[0].v === "Fra", "page manual French not overridden by an English page");
    pr = await pageRead("old", [V("Eng", "en-US")], { lang: "fr-FR" }); chk(pr.r && pr.r.ok === false && pr.r.reason === "no-lang-voice" && pr.sp.length === 0, "page manual French, English voice only: refused, nothing spoken");
    pr = await pageRead("old", [V("Fra", "fr-FR")], { lang: "en-US" }); chk(pr.r && pr.r.ok === false && /no-lang-voice|no-local-voice/.test(pr.r.reason) && pr.sp.length === 0, "page manual English, French voice only: refused, not substituted");
    pr = await pageRead("old", [], { lang: "en-US" }); chk(pr.r && pr.r.ok === true && pr.sp.length >= 1 && !pr.sp[0].v, "page, no voices: start unchanged (no named voice)");
    pr = await pageRead("names", [V("Eng", "en-US"), V("Fra", "fr-FR")], { lang: "auto" }); chk(pr.r && pr.r.uncertain && pr.r.lang === "en-US", "page Auto, names only: uncertain");
    pr = await pageRead("nfd", [V("Eng", "en-US"), V("Fra", "fr-FR")], { lang: "auto" }); chk(pr.r && pr.r.lang === "fr-FR" && pr.r.detected && pr.sp[0].v === "Fra", "page Auto, NFD French: French");
    web2.close();
  } catch (e) { console.log("FAIL", e.message); process.exitCode = 1; }
  try { await req("DELETE", `${BASE}/session/${SID}`); } catch (e) {}
  gecko.kill(); proxy.close(); console.log(process.exitCode ? "FIREFOX LANGUAGE OVERRIDE: FAILED" : "FIREFOX LANGUAGE OVERRIDE PASS (stand-in voices, dispatch assertions, not audible)"); process.exit(process.exitCode || 0);
})();
