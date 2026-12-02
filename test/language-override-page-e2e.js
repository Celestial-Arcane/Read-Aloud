/* Page and selection reading (READ_PAGE message): language mode resolution, Chromium, MOCK speech (dispatch only).
 * Auto confident, Auto uncertain (falls back to the saved manual language, else English, and says so), manual override never
 * overridden by detection, no compatible voice -> explicit refusal, no voices -> existing start behaviour. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const puppeteer = require("puppeteer-core");
const EXT = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
const PAGES = {
  modern: "The harbour festival starts on Friday evening and the music is free for all of the visitors. The lanterns float across the bay at night.",
  old: "Æfter þæm se cyning gefaren wæs, hē æt his burge wunode. Þæt wæs god cyning. Hwæt, wē Gārdena þēodcyninga þrym gefrūnon, hū ðā æþelingas ellen fremedon.",
  names: "Beowulf Grendel Heorot Hrothgar Wealhtheow Unferth Hygelac Hrethric Scyld Scefing Ecgtheow Wiglaf Weohstan Eofor.",
  nfd: "Le festival du port commence vendredi soir. Nous vous attendons tous à côté du café de la gare. Les enfants dansent près de la jetée.".normalize("NFD"),
  french: "Le festival du port commence vendredi soir. Nous vous attendons tous à côté du café de la gare. Les enfants dansent près de la jetée."
};
(async () => {
  const server = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); const t = PAGES[q.url.slice(1)] || PAGES.modern; r.end(`<html><body><article><p>${t}</p><p>${t}</p></article></body></html>`); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); const port = server.address().port;
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-lop-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT, item), path.join(dst, item), { recursive: true });
  fs.mkdirSync(path.join(dst, "test")); fs.copyFileSync(path.join(EXT, "test/fixtures/mock-speech.js"), path.join(dst, "test/mock-speech.js"));
  const mf = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")); mf.host_permissions = ["http://*/*"]; fs.writeFileSync(path.join(dst, "manifest.json"), JSON.stringify(mf, null, 2));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-lop-prof-"))}`] });
  const id = extId(dst); let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const V = (n, l) => ({ name: n, lang: l, voiceURI: n, localService: true });
  const ext = await browser.newPage(); await ext.goto(`chrome-extension://${id}/popup/popup.html`);
  async function read(route, voices, msg) {
    const p = await browser.newPage(); await p.goto(`http://127.0.0.1:${port}/${route}`);
    const resp = await ext.evaluate(async (url, voices, msg) => {
      const tab = (await chrome.tabs.query({})).reverse().find((t) => (t.url || "").includes(url));
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["/test/mock-speech.js"] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (v) => { Object.defineProperty(window.speechSynthesis, "getVoices", { value: () => v, configurable: true }); }, args: [voices] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["/shared/store.js", "/shared/text.js", "/shared/tts-engine.js", "/content/read-page.js"] });
      return chrome.tabs.sendMessage(tab.id, Object.assign({ type: "READ_PAGE", rate: 1 }, msg));
    }, `127.0.0.1:${port}/${route}`, voices, msg);
    await new Promise((r) => setTimeout(r, 300));
    const log = await p.evaluate(() => [...document.querySelectorAll("#__mock_speech_log span")].map((e) => ({ l: e.dataset.lang, v: e.dataset.voice })));
    return { p, resp, log };
  }
  const ALL = [V("Eng", "en-US"), V("Fra", "fr-FR"), V("Ara", "ar-MA")];
  let r = await read("modern", ALL, { lang: "auto" });
  chk(r.resp.ok && r.resp.lang === "en-US" && r.resp.detected && !r.resp.uncertain && r.log[0].v === "Eng", "Auto, modern English: detected en-US, English voice"); await r.p.close();
  r = await read("french", ALL, { lang: "auto" });
  chk(r.resp.ok && r.resp.lang === "fr-FR" && r.resp.detected && r.log[0].v === "Fra", "Auto, French page: detected fr-FR, French voice"); await r.p.close();
  r = await read("old", ALL, { lang: "auto" });
  chk(r.resp.ok && r.resp.uncertain && !r.resp.detected && r.resp.lang === "en-US" && !r.resp.fromPref && r.log[0].v === "Eng", "Auto, Old English (detection uncertain): English default, flagged uncertain, English voice " + JSON.stringify(r.resp)); await r.p.close();
  r = await read("old", ALL, { lang: "auto", prefLang: "fr-FR" });
  chk(r.resp.ok && r.resp.uncertain && r.resp.fromPref && r.resp.lang === "fr-FR" && r.log[0].v === "Fra", "Auto, uncertain, saved manual French: the preferred language is used and flagged (not a text guess)"); await r.p.close();
  r = await read("old", ALL, { lang: "en-US", prefLang: "fr-FR" });
  chk(r.resp.ok && !r.resp.uncertain && r.resp.lang === "en-US" && r.log[0].v === "Eng", "manual English on Old English: no detection, English voice"); await r.p.close();
  r = await read("modern", ALL, { lang: "fr-FR" });
  chk(r.resp.ok && r.resp.lang === "fr-FR" && r.resp.detected === false && r.log[0].v === "Fra", "manual French is not overridden by an English page"); await r.p.close();
  r = await read("old", [V("Eng", "en-US")], { lang: "fr-FR" });
  chk(r.resp.ok === false && r.resp.reason === "no-lang-voice" && r.log.length === 0, "manual French, only English voices: explicit refusal (no-lang-voice), nothing spoken"); await r.p.close();
  r = await read("old", [V("Fra", "fr-FR")], { lang: "en-US" });
  chk(r.resp.ok === false && /no-lang-voice|no-local-voice/.test(r.resp.reason) && r.log.length === 0, "manual English, only a French voice: refused, French voice not substituted (" + r.resp.reason + ")"); await r.p.close();
  r = await read("old", [], { lang: "en-US" });
  chk(r.resp.ok === true && r.log.length >= 1 && !r.log[0].v, "no voices at all: start behaviour unchanged (browser default, no named voice)"); await r.p.close();
  r = await read("names", [V("Eng", "en-US"), V("Fra", "fr-FR")], { lang: "auto" });
  chk(r.resp.ok && r.resp.uncertain && !r.resp.detected && r.resp.lang === "en-US", "Auto, names only (no function words): uncertain, not a confident English guess " + JSON.stringify(r.resp)); await r.p.close();
  r = await read("nfd", [V("Eng", "en-US"), V("Fra", "fr-FR")], { lang: "auto" });
  chk(r.resp.ok && r.resp.lang === "fr-FR" && r.resp.detected && r.log[0].v === "Fra", "Auto, French written with decomposed accents (NFD): detected as French"); await r.p.close();
  await browser.close(); server.close(); console.log(fail ? "LANGUAGE OVERRIDE PAGE: " + fail + " FAILED" : "LANGUAGE OVERRIDE PAGE E2E PASS (mock speech)"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack || e.message); process.exit(2); });
