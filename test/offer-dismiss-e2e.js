/* "Not now" on the optional voice offer must stay dismissed even when a voice-list refresh whose stored-voice check was still pending finishes afterwards.
 * Chromium, headless, real extension page; the stored-voice check is delayed by the test; no audio, no download. Needs RA_CHROME and puppeteer-core. Linux only. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require(process.env.RA_PUPPETEER_CORE || "puppeteer-core");
const EXT = path.resolve(__dirname, "..");
const CHROME = process.env.RA_CHROME; if (!CHROME || !fs.existsSync(CHROME)) { console.error("Set RA_CHROME to a Chromium/Chrome executable path."); process.exit(2); }
function extId() { const m = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ra-dismiss-")), txt = path.join(dir, "t.txt");
  let t = ""; for (let i = 1; i <= 30; i++) t += "This is sentence number " + i + " of a short test document. "; fs.writeFileSync(txt, t);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${EXT}`, "--disable-extensions-except=" + EXT, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-dismiss-prof-"))}`] });
  let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const pg = await browser.newPage(); await pg.setViewport({ width: 390, height: 700 });
  await pg.goto(`chrome-extension://${extId()}/reader/reader.html`);
  await (await pg.$("#file-input")).uploadFile(txt);
  await pg.waitForFunction(() => document.querySelectorAll("#text-view .sentence").length > 10, { timeout: 15000 });
  await pg.waitForFunction(() => { const r = document.getElementById("voice-reco"); return r && r.style.display === "flex" && !r.hidden; }, { timeout: 15000 });
  chk(true, "offer is shown");
  /* Make the next stored-voice check slow, start a voice-list refresh, press "Not now", then let the check finish.
     Watch the offer: after "Not now" it must never be shown again (a later refresh may clear it, so a final-state check alone can miss the bug). */
  await pg.evaluate(() => { window.__release = null; const s = window.speechSynthesis; s.piperStored = () => new Promise((res) => { window.__release = () => res(false); }); s.onvoiceschanged(new Event("voiceschanged")); });
  await pg.waitForFunction(() => typeof window.__release === "function", { timeout: 5000 });
  await pg.click("#voice-reco button:last-child");
  chk(await pg.$eval("#voice-reco", (e) => getComputedStyle(e).display === "none"), "Not now hides the offer");
  await pg.evaluate(() => { const r = document.getElementById("voice-reco"); window.__reshown = false; new MutationObserver(() => { if (r.style.display === "flex" && !r.hidden) window.__reshown = true; }).observe(r, { attributes: true, childList: true }); window.__release(); });
  await new Promise((r) => setTimeout(r, 600));
  chk(!(await pg.evaluate(() => window.__reshown)), "the offer is not shown again after the pending check finishes");
  await browser.close(); console.log(fail ? "OFFER DISMISS: " + fail + " FAILED" : "OFFER DISMISS E2E PASS (headless, no audio)"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
