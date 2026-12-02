/* Language detection vs manual override vs voice availability (Chromium, MOCK speech: dispatch assertions only, nothing is heard).
 * Covers: Auto on modern English; detection failure (Old English letters read as French by the heuristic) with Auto and with manual English;
 * unusual spelling; manual French and Arabic; no voices; no voice for the chosen language; voices still loading; Auto <-> manual switching;
 * persistence of the language mode; the existing refusal; mixed-language text (one language per document, current behaviour); playback after a change. */
require("./diag");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require("puppeteer-core");
const EXT_DIR = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
const MOCK = fs.readFileSync(path.join(EXT_DIR, "test/fixtures/mock-speech.js"), "utf8");
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
// The voice list lives in window.__V so a test can fill it later (voices still loading).
const voicesJs = (list) => `window.__V=${JSON.stringify(list)};Object.defineProperty(window.speechSynthesis,'getVoices',{value:function(){return window.__V;}});`;
const TXT = {
  modern: "The harbour festival starts on Friday evening and the music is free for all of the visitors. The lanterns float across the bay at night.",
  oldNoFn: "Æfter þæm se cyning gefaren wæs, hē æt his burge wunode. Þæt wæs god cyning. Hwæt, wē Gārdena þēodcyninga þrym gefrūnon, hū ðā æþelingas ellen fremedon.",
  names: "Beowulf Grendel Heorot Hrothgar Wealhtheow Unferth Hygelac Hrethric Scyld Scefing Ecgtheow Wiglaf Weohstan Eofor.",
  nfd: "Le festival du port commence vendredi soir. Nous vous attendons tous à côté du café de la gare. Les enfants dansent près de la jetée.".normalize("NFD"),
  spelling: "Wot yer on abaht, guv? Oi sed oi would nip dahn t shop an fetch a pint o milk fer me mum. Gerroff, yer daft apeth, tha knows nowt abaht it.",
  french: fs.readFileSync(path.join(EXT_DIR, "test/fixtures/sample-fr.txt"), "utf8"),
  arabic: fs.readFileSync(path.join(EXT_DIR, "test/fixtures/sample-ar.txt"), "utf8"),
  mixed: "The meeting is at noon on Friday. Le festival du port commence vendredi soir et les musiciens jouent dans la rue pour tout le monde. Thanks everyone for coming."
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ra-lo-txt-")); for (const k in TXT) fs.writeFileSync(path.join(tmp, k + ".txt"), TXT[k]);
(async () => {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-lo-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT_DIR, item), path.join(dst, item), { recursive: true });
  fs.copyFileSync(path.join(EXT_DIR, "manifest.json"), path.join(dst, "manifest.json"));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-lo-prof-"))}`] });
  const base = `chrome-extension://${extId(dst)}`;
  const V = (n, l) => ({ name: n, lang: l, voiceURI: n, localService: true, default: false });
  const ALL = [V("Eng", "en-US"), V("Ara", "ar-MA"), V("Fra", "fr-FR")];
  let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function open(voices, o) {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(MOCK + "\n" + voicesJs(voices));
    await page.goto(`${base}/reader/reader.html`);
    if (!(o && o.keep)) { await page.evaluate(() => new Promise((r) => RAStore.clearAll(r))); await page.reload(); }
    return page;
  }
  const pick = async (page, v) => { await page.evaluate((x) => { const s = document.getElementById("language"); s.value = x; s.dispatchEvent(new Event("change")); }, v); await sleep(150); };
  async function load(page, name) {
    await (await page.$("#file-input")).uploadFile(path.join(tmp, name + ".txt"));
    await page.waitForFunction(() => /^Loaded|Could not|No readable/.test(document.getElementById("progress").textContent), { timeout: 20000 }); await sleep(300);
  }
  const play = async (page) => { await page.click("#play-toggle"); await sleep(500); };
  const spoken = (page) => page.evaluate(() => [...document.querySelectorAll("#__mock_speech_log span")].map((e) => ({ t: e.textContent, l: e.dataset.lang, v: e.dataset.voice })));
  const info = (page) => page.evaluate(() => ({ sel: document.getElementById("language").value, notice: document.getElementById("voice-notice").textContent, voice: (document.getElementById("voice").selectedOptions[0] || {}).textContent, progress: document.getElementById("progress").textContent }));

  console.log("-- 1 Auto, modern English");
  { const p = await open(ALL); await pick(p, "auto"); await load(p, "modern"); await play(p); const u = await spoken(p), i = await info(p);
    chk(i.sel === "auto" && u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng", "Auto: modern English detected, spoken en-US with the English voice " + JSON.stringify(u[0]));
    chk(!/could not be detected/.test(i.notice), "Auto: no uncertainty note for modern English"); await p.close(); }

  console.log("-- 2 detection failure (Old English letters look French to the heuristic)");
  { const p = await open(ALL); await pick(p, "auto"); await load(p, "oldNoFn"); await play(p); let u = await spoken(p), i = await info(p);
    chk(/could not be detected with confidence/.test(i.notice), "Auto: uncertain detection is reported, not guessed: " + i.notice.slice(0, 90));
    chk(u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng", "Auto + uncertain: falls back to English (no French voice used) " + JSON.stringify(u[0]));
    await p.close();
    const q = await open(ALL); await pick(q, "en-US"); await load(q, "oldNoFn"); await play(q); u = await spoken(q); i = await info(q);
    chk(u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng" && !/No voice|could not be detected/.test(i.notice), "manual English: text is read with the English voice, no refusal and no detection note"); await q.close(); }

  console.log("-- 2b adversarial: no function words at all, and decomposed (NFD) French");
  { const p = await open(ALL); await pick(p, "auto"); await load(p, "names"); await play(p); const u = await spoken(p), i = await info(p);
    chk(/could not be detected with confidence/.test(i.notice) && u.length >= 1 && u[0].l === "en-US", "Auto, names only: reported as uncertain, English fallback, not a confident guess"); await p.close();
    const q = await open(ALL); await pick(q, "auto"); await load(q, "nfd"); await play(q); const w = await spoken(q);
    chk(w.length >= 1 && w[0].l === "fr-FR" && w[0].v === "Fra", "Auto, NFD French: detected as French, French voice"); await q.close(); }

  console.log("-- 3/4 Old English and unusual spelling, manual English");
  for (const n of ["oldNoFn", "spelling"]) { const p = await open(ALL); await pick(p, "en-US"); await load(p, n); await play(p); const u = await spoken(p);
    chk(u.length >= 1 && u[0].l === "en-US" && u[0].v === "Eng", n + ": manual English speaks " + JSON.stringify(u[0] && u[0].t.slice(0, 30))); await p.close(); }

  console.log("-- 5/6 manual French and Arabic");
  { const p = await open(ALL); await pick(p, "fr-FR"); await load(p, "french"); await play(p); const u = await spoken(p);
    chk(u.length >= 1 && u[0].l === "fr-FR" && u[0].v === "Fra", "manual French: fr-FR with the French voice"); await p.close();
    const a = await open(ALL); await pick(a, "ar-MA"); await load(a, "arabic"); await play(a); const w = await spoken(a);
    chk(w.length >= 1 && w[0].l === "ar-MA" && w[0].v === "Ara", "manual Arabic: ar-MA with the Arabic voice"); await a.close(); }

  console.log("-- 7 no voices at all (reader keeps today's behaviour: attempts with the browser default, no named voice, language kept)");
  { const p = await open([]); await pick(p, "fr-FR"); await load(p, "french"); await play(p); const u = await spoken(p), i = await info(p);
    chk(i.sel === "fr-FR" && u.length >= 1 && u[0].l === "fr-FR" && !u[0].v, "empty list: French stays selected, utterance lang fr-FR, no unrelated voice named " + JSON.stringify(u[0] && { l: u[0].l, v: u[0].v })); await p.close(); }

  console.log("-- 8/12 voices exist but none for the chosen language: explicit refusal, nothing spoken, no other voice");
  { const p = await open([V("Eng", "en-US")]); await pick(p, "fr-FR"); await load(p, "french"); await play(p); const u = await spoken(p), i = await info(p);
    chk(/No voice for French/.test(i.notice), "notice: " + i.notice.slice(0, 80)); chk(u.length === 0, "nothing was spoken (no English voice substituted)");
    chk(/No voice for this language is available/.test(i.progress), "playback paused with an explicit message"); await p.close();
    const q = await open([V("Eng", "en-US")]); await pick(q, "auto"); await load(q, "french"); await play(q); const w = await spoken(q), j = await info(q);
    chk(w.length === 0 && /No voice for French/.test(j.notice), "Auto + confidently detected French without a French voice: still refused (existing protection)"); await q.close(); }

  console.log("-- 9 voices still loading");
  { const p = await open([]); await pick(p, "fr-FR"); await load(p, "french");
    await p.evaluate(() => { window.__V.push({ name: "Eng", lang: "en-US", voiceURI: "Eng", localService: true }, { name: "Fra", lang: "fr-FR", voiceURI: "Fra", localService: true }); speechSynthesis.onvoiceschanged && speechSynthesis.onvoiceschanged(); }); await sleep(300);
    const i = await info(p); chk(i.sel === "fr-FR" && i.voice === "Fra (fr-FR, local)", "voice list arrives later: French voice selected without reselecting the language (" + i.voice + ")");
    await play(p); const u = await spoken(p); chk(u.length >= 1 && u[0].l === "fr-FR" && u[0].v === "Fra", "playback uses the voice that arrived"); await p.close(); }

  console.log("-- 10 switching Auto <-> manual");
  { const p = await open(ALL); await pick(p, "fr-FR"); await load(p, "modern"); let i = await info(p);
    chk(i.sel === "fr-FR" && /Fra/.test(i.voice || ""), "manual French stays on an English document (no detection override)");
    await pick(p, "auto"); i = await info(p); chk(i.sel === "auto" && /Eng/.test(i.voice || ""), "back to Auto: the document is detected again, English voice listed (" + i.voice + ")");
    await pick(p, "ar-MA"); i = await info(p); chk(i.sel === "ar-MA" && /Ara/.test(i.voice || ""), "manual Arabic after Auto"); await p.close(); }

  console.log("-- 11 persistence of the language mode");
  { const p = await open(ALL); await pick(p, "fr-FR"); await p.close();
    const q = await open(ALL, { keep: true }); await sleep(300); let i = await info(q); chk(i.sel === "fr-FR", "manual French restored after reopening the reader"); 
    const pop = await browser.newPage(); await pop.goto(`${base}/popup/popup.html`); await sleep(300);
    chk((await pop.$eval("#lang", (s) => s.value)) === "fr-FR" && /manual/.test(await pop.$eval("#lang-state", (e) => e.textContent)), "popup shows French and says manual");
    await pop.select("#lang", "auto"); await sleep(200); await pop.close();
    const r = await open(ALL, { keep: true }); await sleep(300); i = await info(r); chk(i.sel === "auto", "Auto restored and shown as Auto"); await q.close(); await r.close();
    const c = await open(ALL); await sleep(200); chk((await info(c)).sel === "en-US", "after clearing saved data: default again (English)"); await c.close(); }

  console.log("-- 13 mixed-language text: one language per document (current behaviour, unchanged)");
  { const p = await open(ALL); await pick(p, "auto"); await load(p, "mixed"); await p.evaluate(() => document.documentElement.setAttribute("data-mock-auto-end", "5")); await play(p); await sleep(1500); const u = await spoken(p);
    const langs = [...new Set(u.map((x) => x.l))]; chk(u.length >= 2 && langs.length === 1, "all utterances share one language: " + JSON.stringify(langs)); await p.close(); }

  console.log("-- 14 playback after changing the language");
  { const p = await open(ALL); await pick(p, "en-US"); await load(p, "modern"); await play(p); const before = (await spoken(p)).length;
    await pick(p, "fr-FR"); await p.click("#stop").catch(() => {}); await sleep(200); await play(p); const u = await spoken(p);
    const last = u[u.length - 1]; chk(before >= 1 && u.length > before && last.l === "fr-FR" && last.v === "Fra", "after the change the next playback uses French/Fra " + JSON.stringify(last && { l: last.l, v: last.v }));
    chk(!/error|failed/i.test((await info(p)).progress), "no error state after the change"); await p.close(); }

  console.log("-- 15 second document with the same detected language refreshes the notice");
  { const p = await open(ALL); await load(p, "french"); let i = await info(p);
    chk(/Detected French/.test(i.notice) && /french\.txt/.test(i.notice), "first French document: note names it: " + i.notice.slice(0, 80));
    await load(p, "nfd"); i = await info(p);
    chk(i.sel === "fr-FR", "language stays French");
    chk(!/french\.txt/.test(i.notice), "second document: the first document's note is gone, not left on screen: [" + i.notice.slice(0, 80) + "]"); await p.close(); }
  await browser.close(); console.log(fail ? "LANGUAGE OVERRIDE: " + fail + " FAILED" : "LANGUAGE OVERRIDE E2E PASS (mock speech)"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack || e.message); process.exit(2); });
