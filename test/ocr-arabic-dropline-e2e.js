/* Arabic scan where one pass of the engine drops its first line (real OCR, Chromium headless).
 * The fixture is a SYNTHETIC three-line Arabic page rendered to an image; it has no text layer.
 * Expect all three lines: the first starts with "هذا اختبار" and the page holds about 118 Arabic letters. */
const fs = require("node:fs"), path = require("node:path");
const puppeteer = require(process.env.RA_PUPPETEER_CORE || "puppeteer-core");
const EXT = path.resolve(__dirname, ".."), CHROME = process.env.RA_CHROME;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
(async () => {
  const dst = fs.mkdtempSync("/tmp/ra-dl-ext-");
  for (const i of ["shared", "content", "popup", "reader", "icons", "vendor", "piper", "manifest.json"]) fs.cpSync(path.join(EXT, i), path.join(dst, i), { recursive: true });
  const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", "--load-extension=" + dst, "--disable-extensions-except=" + dst, "--user-data-dir=" + fs.mkdtempSync("/tmp/ra-dl-p-")] });
  try {
    const sw = await b.waitForTarget((t) => t.type() === "service_worker", { timeout: 15000 });
    const id = new URL(sw.url()).host;
    const p = await b.newPage(); await p.setViewport({ width: 900, height: 800 });
    await p.goto(`chrome-extension://${id}/reader/reader.html`); await sleep(800);
    await (await p.$("#file-input")).uploadFile(path.join(__dirname, "fixtures/scanned-ar-dropline.pdf"));
    await p.waitForFunction(() => /^Loaded/.test(document.getElementById("progress").textContent), { timeout: 110000 });
    await sleep(400);
    const t = await p.evaluate(() => document.getElementById("text-view").textContent);
    const letters = (t.match(/[\u0600-\u06FF]/g) || []).length;
    console.log("  text:", t.replace(/\s+/g, " ").trim().slice(0, 160));
    chk(t.includes("\u0647\u0630\u0627 \u0627\u062e\u062a\u0628\u0627\u0631"), "first line (\u0647\u0630\u0627 \u0627\u062e\u062a\u0628\u0627\u0631) is present");
    chk(t.includes("\u064a\u062c\u0628 \u0623\u0646") && t.includes("\u0642\u0631\u0623 \u0623\u062d\u0645\u062f"), "second and third lines are present");
    chk(letters >= 110, "Arabic letters " + letters + " >= 110");
  } finally { await b.close(); }
  console.log(fail ? "OCR ARABIC DROPLINE: FAIL" : "OCR ARABIC DROPLINE: PASS");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
