/* Arabic at 320 px: Settings open, A+ x3, right-click read-from-word, then collapse the player while playing.
 * Chromium, MOCK speech (layout/queue only, not audible). Checks no horizontal overflow, the active sentence stays
 * below the sticky controls and inside the viewport, rtl kept, queue from the clicked word. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require("puppeteer-core");
const EXT_DIR = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
const FIX = (n) => path.join(EXT_DIR, "test", "fixtures", n);
const MOCK = fs.readFileSync(FIX("mock-speech.js"), "utf8");
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-as-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT_DIR, item), path.join(dst, item), { recursive: true });
  fs.copyFileSync(path.join(EXT_DIR, "manifest.json"), path.join(dst, "manifest.json"));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-as-ud-"))}`] });
  let fail = 0; const ck = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const sents = fs.readFileSync(FIX("sample-ar-long.txt"), "utf8").trim().split(/(?<=\.)\s+/);
  const geom = (pg) => pg.evaluate(() => { const c = document.getElementById("controls").getBoundingClientRect(); const sp = document.querySelector("#text-view .sentence.speaking"); const r = sp && sp.getBoundingClientRect(); return { iw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, ctlBottom: Math.round(c.bottom), spTop: r ? Math.round(r.top) : null, spBottom: r ? Math.round(r.bottom) : null, dir: getComputedStyle(document.getElementById("text-view")).direction, fs: parseFloat(getComputedStyle(document.getElementById("text-view")).fontSize) }; });
  const W = 320, H = 568;
  const pg = await browser.newPage(); await pg.evaluateOnNewDocument(MOCK); await pg.setViewport({ width: W, height: H });
  await pg.goto(`chrome-extension://${extId(dst)}/reader/reader.html`); await (await pg.$("#file-input")).uploadFile(FIX("sample-ar-long.txt"));
  await pg.waitForFunction(() => /^Loaded/.test(document.getElementById("progress").textContent), { timeout: 30000 });
  await pg.select("#language", "ar").catch(() => {}); await sleep(800);
  const f0 = (await geom(pg)).fs;
  await pg.click("#toggle-settings"); await sleep(300);
  for (let i = 0; i < 3; i++) { await pg.click("#size-up"); await sleep(150); }
  let g = await geom(pg);
  ck(g.iw === W && g.fs > f0, `innerWidth ${g.iw}; text size ${f0} -> ${g.fs} px after A+ x3`);
  ck(g.sw <= g.cw && g.dir === "rtl", `Settings open, larger text: no horizontal overflow (scrollWidth ${g.sw}, clientWidth ${g.cw}), rtl`);
  // A-: three steps back to the starting size, then down to the smallest size; layout stays inside the viewport. Then A+ x3 again.
  for (let i = 0; i < 3; i++) { await pg.click("#size-down"); await sleep(150); }
  g = await geom(pg); ck(g.fs === f0 && g.sw <= g.cw, `A- x3 returns to the starting size (${g.fs} px, started ${f0}); no overflow (scrollWidth ${g.sw}, clientWidth ${g.cw})`);
  let prev = -1; for (let i = 0; i < 12 && g.fs !== prev; i++) { prev = g.fs; await pg.click("#size-down"); await sleep(120); g = await geom(pg); }
  const fmin = g.fs; ck(fmin < f0 && g.sw <= g.cw && g.dir === "rtl", `A- to the smallest size: ${fmin} px (< ${f0}), no overflow (scrollWidth ${g.sw}, clientWidth ${g.cw}), rtl`);
  await pg.screenshot({ path: path.join(process.env.RA_OUT || "/tmp", "as-min-320.png") });
  for (let i = 0; i < 3 + Math.max(0, Math.round((f0 - fmin) / 2)); i++) { await pg.click("#size-up"); await sleep(120); }
  g = await geom(pg); ck(g.fs >= f0 + 2 && g.sw <= g.cw, `A+ again: ${g.fs} px, no overflow`);
  const si = 2, words = sents[si].split(" "), at = words[0].length + 1, mid = 2;
  const pt = await pg.evaluate((si, at, mid) => { const span = document.querySelectorAll("#text-view .sentence")[si]; span.scrollIntoView({ block: "center" }); const tn = span.firstChild; const r = document.createRange(); r.setStart(tn, at + mid); r.setEnd(tn, at + mid + 1); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, si, at, mid);
  await pg.mouse.click(pt.x, pt.y, { button: "right" }); await sleep(250);
  const sp = await pg.evaluate(() => window.__mockSpeech.spoken.slice());
  ck(sp[0] === sents[si].slice(at), `larger text, Settings open: starts at the clicked word: ${JSON.stringify(sp[0])}`);
  await pg.screenshot({ path: path.join(process.env.RA_OUT || "/tmp", "as-open-320.png") });
  await pg.click("#toggle-collapse"); await sleep(900);
  g = await geom(pg);
  ck(g.sw <= g.cw, `collapsed: no horizontal overflow (scrollWidth ${g.sw}, clientWidth ${g.cw})`);
  ck(g.spTop !== null && (g.spTop >= g.ctlBottom - 1 && g.spBottom <= g.vh), `collapsed: speaking sentence below the strip and inside the viewport (strip bottom ${g.ctlBottom}, sentence ${g.spTop}-${g.spBottom}, vh ${g.vh})`);
  await pg.screenshot({ path: path.join(process.env.RA_OUT || "/tmp", "as-collapsed-320.png") });
  await browser.close(); console.log(fail ? "ARABIC SETTINGS/SIZE FAIL" : "ARABIC SETTINGS/SIZE PASS (mock speech)"); process.exit(fail ? 1 : 0);
})();
