/* The optional Piper voice offer (shown for English) must not grow the sticky player:
 * it sits in normal page flow under #controls. Chromium, headless, real extension pages; no audio, no download is started.
 * Needs RA_CHROME (Chromium executable) and puppeteer-core (RA_PUPPETEER_CORE or node_modules). Screenshots go to RA_OUT. Run on Linux only; other platforms untested. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require(process.env.RA_PUPPETEER_CORE || "puppeteer-core");
const EXT = path.resolve(__dirname, "..");
const CHROME = process.env.RA_CHROME; if (!CHROME || !fs.existsSync(CHROME)) { console.error("Set RA_CHROME to a Chromium/Chrome executable path."); process.exit(2); }
const OUT = process.env.RA_OUT || path.join(os.tmpdir(), "readaloud-test-out"); fs.mkdirSync(OUT, { recursive: true });
function extId() { const m = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
(async () => {
  const txt = path.join(OUT, "offer-long.txt"); let t = ""; for (let i = 1; i <= 80; i++) t += "This is sentence number " + i + " of a long test document used to check the reading layout. "; fs.writeFileSync(txt, t);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${EXT}`, "--disable-extensions-except=" + EXT, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-offer-prof-"))}`] });
  const id = extId(); let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  for (const [w, h] of [[1280, 800], [768, 900], [390, 700], [320, 568]]) {
    const pg = await browser.newPage(); await pg.setViewport({ width: w, height: h });
    await pg.goto(`chrome-extension://${id}/reader/reader.html`);
    await (await pg.$("#file-input")).uploadFile(txt);
    await pg.waitForFunction(() => document.querySelectorAll("#text-view .sentence").length > 10, { timeout: 15000 });
    await pg.waitForFunction(() => { const r = document.getElementById("voice-reco"); return r && r.style.display === "flex" && !r.hidden; }, { timeout: 15000 }).catch(() => {});
    const m = await pg.evaluate(() => { const r = document.getElementById("voice-reco"), c = document.getElementById("controls"); const rb = r && r.getBoundingClientRect(), cb = c.getBoundingClientRect(); return { shown: !!(r && r.style.display === "flex" && !r.hidden), inside: !!(r && r.closest("#controls")), below: !!(rb && rb.top >= cb.bottom - 1), ctrlH: Math.round(cb.height), rw: rb && Math.round(rb.right), vw: innerWidth, sw: document.documentElement.scrollWidth, text: r ? r.textContent.slice(0, 120) : "" }; });
    chk(m.shown, `${w}px offer is shown for English: ${m.text}`);
    chk(!m.inside && m.below, `${w}px offer is outside the sticky player and below it`);
    chk(m.ctrlH <= h * 0.4, `${w}px sticky player ${m.ctrlH}px of ${h}px with the offer shown (<=40%)`);
    chk(m.sw <= m.vw && m.rw <= m.vw, `${w}px no horizontal overflow with the offer`);
    await pg.screenshot({ path: path.join(OUT, `offer-${w}-top.png`) });
    await pg.evaluate(() => window.scrollTo(0, 1500)); const top = await pg.$eval("#controls", (e) => Math.round(e.getBoundingClientRect().top));
    const off = w <= 480 ? 8 : 12; chk(Math.abs(top - off) <= 1, `${w}px player stays sticky at the design offset (top: var(--space-3) = ${off}px) after scrolling (top=${top})`);
    await pg.screenshot({ path: path.join(OUT, `offer-${w}-scrolled.png`) });
    await pg.evaluate(() => window.scrollTo(0, 0));
    const buttons = await pg.$$eval("#voice-reco button", (b) => b.map((x) => x.textContent)); chk(buttons.length === 2 && /^Choose /.test(buttons[0]) && buttons[1] === "Not now", `${w}px offer buttons: ${JSON.stringify(buttons)}`);
    await pg.click("#voice-reco button:last-child"); chk(await pg.$eval("#voice-reco", (e) => getComputedStyle(e).display === "none"), `${w}px Not now hides the offer`);
    await pg.close();
  }
  await browser.close(); console.log(fail ? "OFFER LAYOUT: " + fail + " FAILED" : "OFFER LAYOUT E2E PASS (headless, no audio)"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("ERR", e.message); process.exit(1); });
