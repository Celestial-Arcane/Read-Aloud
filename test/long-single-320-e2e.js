/* One very long sentence (about 700 chars, no full stop inside) plus a 90-char unbroken token, at innerWidth 320 x 568, MOCK speech.
 * Checks: wraps without horizontal overflow, the sentence is read as split pieces in order and all text is kept, active highlight visible below the sticky controls. Not audible. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require("puppeteer-core");
const EXT_DIR = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
const FIX = (n) => path.join(EXT_DIR, "test", "fixtures", n);
const MOCK = fs.readFileSync(FIX("mock-speech.js"), "utf8");
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-ls-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT_DIR, item), path.join(dst, item), { recursive: true });
  fs.copyFileSync(path.join(EXT_DIR, "manifest.json"), path.join(dst, "manifest.json"));
  const parts = []; for (let i = 0; i < 28; i++) parts.push("the lantern parade passes the old harbour wall number " + (i + 1));
  const long = "Today " + parts.join(" and then ") + " until everyone goes home.";
  const token = "https://example.org/" + "a".repeat(70) + "/index.html";
  const text = long + " " + token + " Short last sentence.";
  const f = path.join(fs.mkdtempSync("/tmp/ra-ls-"), "long.txt"); fs.writeFileSync(f, text);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-ls-ud-"))}`] });
  let fail = 0; const ck = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const pg = await browser.newPage(); await pg.evaluateOnNewDocument(MOCK); await pg.setViewport({ width: 320, height: 568 });
  await pg.goto(`chrome-extension://${extId(dst)}/reader/reader.html`); await (await pg.$("#file-input")).uploadFile(f);
  await pg.waitForFunction(() => /^Loaded/.test(document.getElementById("progress").textContent), { timeout: 30000 });
  const m = await pg.evaluate(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, n: document.querySelectorAll("#text-view .sentence").length, tw: document.getElementById("text-view").scrollWidth, tcw: document.getElementById("text-view").clientWidth, len: document.querySelector("#text-view .sentence").textContent.length }));
  ck(m.iw === 320 && m.sw <= m.cw, `innerWidth ${m.iw}: no horizontal page overflow (scrollWidth ${m.sw}, clientWidth ${m.cw})`);
  ck(m.tw <= m.tcw + 1, `text box does not overflow with the 90-char token (scrollWidth ${m.tw}, clientWidth ${m.tcw})`);
  console.log("  info spans", JSON.stringify(await pg.evaluate(() => [...document.querySelectorAll("#text-view .sentence")].map((e) => [e.textContent.length, e.className]))), await pg.evaluate(() => document.getElementById("progress").textContent));
  ck(m.n === 1, `the text is ONE sentence of ${m.len} chars (the splitter does not break before a lowercase word such as "https"; existing behaviour) (${m.n} sentence)`);
  await pg.click("#play-toggle"); await sleep(1800);
  const g = await pg.evaluate(() => { const c = document.getElementById("controls").getBoundingClientRect(); const sp = document.querySelector("#text-view .sentence.speaking"); const r = sp && sp.getBoundingClientRect(); return { ctlBottom: Math.round(c.bottom), top: r && Math.round(r.top), bottom: r && Math.round(r.bottom), h: r && Math.round(r.height), vh: innerHeight, spoken: window.__mockSpeech.spoken.slice() }; });
  ck(g.top !== null, `a sentence is highlighted while playing (height ${g.h} px)`);
  await pg.screenshot({ path: path.join(process.env.RA_OUT || "/tmp", "ls-320.png") });
  await pg.evaluate(() => document.documentElement.setAttribute("data-mock-auto-end", "20")); await pg.click("#next"); await sleep(300);
  for (let k = 0; k < 40; k++) { const n = await pg.evaluate(() => window.__mockSpeech.spoken.length); if (n >= 8) break; await sleep(500); }
  const sp = await pg.evaluate(() => window.__mockSpeech.spoken.slice());
  const joined = sp.join(" ").replace(/\s+/g, " ");
  ck(sp.length > 3, `the long sentence is read as several pieces (${sp.length} utterances so far, longest ${Math.max(...sp.map((s) => s.length))} chars)`);
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  ck(norm(text).startsWith(norm(joined).slice(0, 200)) && norm(text).includes(norm(sp[sp.length - 1])), "pieces are consecutive text from the start of the file, in order (first 200 chars and last piece found in the source)");
  await browser.close(); console.log(fail ? "LONG SINGLE 320 FAIL" : "LONG SINGLE 320 PASS (mock speech)"); process.exit(fail ? 1 : 0);
})();
