/* The voice picker has an accessible name: the button reads "Voice: <current voice>" and the list is named "Voice" (not the label's text plus every option).
 * Chromium, headless, real extension page; reads the browser accessibility tree. No audio. Needs RA_CHROME and puppeteer-core. Linux only. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require(process.env.RA_PUPPETEER_CORE || "puppeteer-core");
const EXT = path.resolve(__dirname, "..");
const CHROME = process.env.RA_CHROME; if (!CHROME || !fs.existsSync(CHROME)) { console.error("Set RA_CHROME to a Chromium/Chrome executable path."); process.exit(2); }
function extId() { const m = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${EXT}`, "--disable-extensions-except=" + EXT, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-vname-prof-"))}`] });
  let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const pg = await browser.newPage(); await pg.setViewport({ width: 1000, height: 700 });
  await pg.goto(`chrome-extension://${extId()}/reader/reader.html`);
  await pg.waitForSelector(".vdd-button", { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1500));
  const cur = await pg.$eval(".vdd-current", (e) => e.textContent.trim());
  const snap = await pg.accessibility.snapshot({ interestingOnly: false });
  const nodes = []; (function walk(n) { if (!n) return; nodes.push(n); (n.children || []).forEach(walk); })(snap);
  const btn = nodes.find((n) => n.role === "button" && /Voice/.test(n.name || "") && n.haspopup);
  const btnAny = nodes.find((n) => n.role === "button" && n.haspopup);
  console.log("  info current voice:", cur, "| button name:", btnAny && btnAny.name);
  chk(!!cur, "a current voice is shown");
  chk(!!btn && btn.name === "Voice: " + cur, `button accessible name is "Voice: ${cur}"`);
  const list = await pg.$eval(".vdd-listbox", (e) => e.getAttribute("aria-label"));
  chk(list === "Voice", `list is named "Voice" (got ${JSON.stringify(list && list.slice(0, 40))})`);
  await browser.close(); console.log(fail ? "VOICE PICKER NAME: " + fail + " FAILED" : "VOICE PICKER NAME E2E PASS (headless, no audio)"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
