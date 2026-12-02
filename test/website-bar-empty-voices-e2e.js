/* Website bar language change with an EMPTY and a NON-EMPTY voice list, Chromium, MOCK speech (not audible). Regression: with zero voices a French/Arabic request must be refused with a notice and the selection must not change. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const puppeteer = require("puppeteer-core");
const EXT = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
const para = "The harbour festival starts on Friday evening. Everyone is welcome at the pier and the music is free for all visitors. The lanterns float across the bay at night. ";
(async () => {
  const server = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); if (q.url === "/nested") { r.end(`<html lang="en"><head><meta name="viewport" content="width=device-width"></head><body><div style="border:2px solid #888;padding:8px"><div style="border:2px solid #36c;padding:8px"><div style="border:2px solid #c63;padding:8px"><div style="border:2px solid #3a3;padding:8px">${para.repeat(2)}<div style="border:2px solid #a3a;padding:8px">${para.repeat(2)}<canvas>Canvas fallback silent.</canvas></div></div></div></div></div></body></html>`); return; }
    if (q.url === "/long") { r.end(`<html lang="en"><head><meta name="viewport" content="width=device-width"></head><body><article>${Array.from({ length: 14 }, (_, i) => "<p>Paragraph " + (i + 1) + ". " + para.repeat(3) + "</p>").join("")}</article></body></html>`); return; }
    r.end(`<html lang="en"><head><meta name="viewport" content="width=device-width"></head><body><article>${"<p>" + para.repeat(3) + "</p>".repeat(1)}${"<p>" + para.repeat(3) + "</p>"}</article></body></html>`); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); const port = server.address().port;
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-web-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT, item), path.join(dst, item), { recursive: true });
  fs.mkdirSync(path.join(dst, "test")); fs.copyFileSync(path.join(EXT, "test/fixtures/mock-speech.js"), path.join(dst, "test/mock-speech.js"));
  const mf = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")); mf.host_permissions = ["http://*/*"]; fs.writeFileSync(path.join(dst, "manifest.json"), JSON.stringify(mf, null, 2));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-web-prof-"))}`] });
  const id = extId(dst); let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const V = (n, l) => ({ name: n, lang: l, voiceURI: n, localService: true });
  const ext = await browser.newPage(); await ext.goto(`chrome-extension://${id}/popup/popup.html`);
  chk((await ext.$eval("#lang", (s) => s.value)) === "en-US", "popup language default is English (United States)");
  async function run(w, h, voices, route) {
    const p = await browser.newPage(); await p.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600, deviceScaleFactor: 2 });
    await p.goto(`http://127.0.0.1:${port}/${route || ""}`);
    const resp = await ext.evaluate(async (url, voices) => {
      const tab = (await chrome.tabs.query({})).reverse().find((t) => (t.url || "").includes(url));
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["/test/mock-speech.js"] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (v) => { Object.defineProperty(window.speechSynthesis, "getVoices", { value: () => v, configurable: true }); }, args: [voices] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["/shared/store.js", "/shared/text.js", "/shared/tts-engine.js", "/content/read-page.js"] });
      return chrome.tabs.sendMessage(tab.id, { type: "READ_PAGE", rate: 1 });
    }, `127.0.0.1:${port}/${route || ""}`, voices);
    return { p, resp };
  }
  const selLang = (p, v) => p.evaluate((l) => { const s = document.getElementById("readaloud-control-bar").shadowRoot.getElementById("readaloud-lang"); s.value = l; s.dispatchEvent(new Event("change", { bubbles: true })); }, v);
  const langVal = (p) => p.evaluate(() => document.getElementById("readaloud-control-bar").shadowRoot.getElementById("readaloud-lang").value);

  const notice = (p, re) => p.evaluate((s) => [...document.querySelectorAll("[role=status]")].some((e) => new RegExp(s).test(e.textContent)), re.source);
  const log = (p) => p.evaluate(() => [...document.querySelectorAll("#__mock_speech_log span")].map((e) => ({ l: e.dataset.lang, v: e.dataset.voice })));
  {
    const { p, resp } = await run(1024, 768, []);
    chk(resp && resp.ok, "empty voice list: page read starts");
    await p.waitForSelector("#readaloud-control-bar"); await new Promise((r) => setTimeout(r, 400));
    await selLang(p, "fr-FR"); await new Promise((r) => setTimeout(r, 500));
    chk((await langVal(p)) === "en-US", "empty list: French refused, selection stays English");
    chk(await notice(p, /No voice for French/), "empty list: notice says no voice for French");
    await selLang(p, "ar-MA"); await new Promise((r) => setTimeout(r, 500));
    chk((await langVal(p)) === "en-US", "empty list: Arabic refused, selection stays English");
    chk(await notice(p, /No voice for Arabic/), "empty list: notice says no voice for Arabic");
    chk(!(await log(p)).some((u) => u.l === "fr-FR" || /^ar/.test(u.l || "")), "empty list: nothing dispatched in French or Arabic");
    await p.close();
  }
  {
    const { p } = await run(1024, 768, [V("Eng", "en-US"), V("Fra", "fr-FR")]);
    await p.waitForSelector("#readaloud-control-bar"); await new Promise((r) => setTimeout(r, 400));
    await selLang(p, "fr-FR"); await new Promise((r) => setTimeout(r, 500));
    chk((await langVal(p)) === "fr-FR", "non-empty list: French accepted (voice exists)");
    chk(!(await notice(p, /No voice for French/)), "non-empty list: no refusal notice for French");
    await selLang(p, "ar-MA"); await new Promise((r) => setTimeout(r, 500));
    chk((await langVal(p)) === "fr-FR", "non-empty list: Arabic refused, selection stays French");
    chk(await notice(p, /No voice for Arabic/), "non-empty list: notice says no voice for Arabic");
    await p.close();
  }
  await browser.close(); console.log(fail ? "WEBSITE BAR EMPTY-VOICES: " + fail + " FAILED" : "WEBSITE BAR EMPTY-VOICES PASS (mock speech)"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.message); process.exit(2); });
