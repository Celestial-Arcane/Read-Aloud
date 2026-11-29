/* LONG SENTENCE (>260 chars) through the real reader: split parts, highlight and read-from-word. MOCK speech.
 * (derived from read-from-word-e2e) Right-click "read from this word" in the reader page (Chromium/Brave), MOCK speech.
 * A real right-click (mouse button 2) on a word starts at exactly that word and the queue
 * continues through every remaining sentence to the last word. Mock speech: queueing only. */
const assert = require("node:assert"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require("puppeteer-core");
const EXT_DIR = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
const FIX = (n) => path.join(EXT_DIR, "test", "fixtures", n);
const MOCK = fs.readFileSync(FIX("mock-speech.js"), "utf8");
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
(async () => {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-rf-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT_DIR, item), path.join(dst, item), { recursive: true });
  fs.copyFileSync(path.join(EXT_DIR, "manifest.json"), path.join(dst, "manifest.json"));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-rf-prof-"))}`] });
  const V = (n, l) => ({ name: n, lang: l, voiceURI: n, localService: true, default: false });
  const voices = JSON.stringify([V("Eng", "en-US")]);
  let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  async function fresh() {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(MOCK + `\nObject.defineProperty(window.speechSynthesis,'getVoices',{value:function(){return ${voices};}});`);
    await page.setViewport({ width: 1000, height: 700 });
    await page.goto(`chrome-extension://${extId(dst)}/reader/reader.html`);
    await (await page.$("#file-input")).uploadFile(FIX("sample-longsentence.txt"));
    await page.waitForFunction(() => /^Loaded/.test(document.getElementById("progress").textContent), { timeout: 30000 });
    return page;
  }
  // Viewport point inside a given word (nth occurrence char index in the sentence span), optionally mid-word.
  const pointOf = (page, spanIdx, word, inside) => page.evaluate((spanIdx, word, inside) => {
    const span = document.querySelectorAll("#text-view .sentence")[spanIdx];
    const tn = span.firstChild, at = tn.data.indexOf(word);
    const r = document.createRange(); r.setStart(tn, at + inside); r.setEnd(tn, at + inside + 1);
    const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, spanIdx, word, inside);
  const spokenLog = (page) => page.evaluate(() => window.__mockSpeech.spoken.slice());
  const LONG = fs.readFileSync(FIX("sample-longsentence.txt"), "utf8").split(/\n\n/).map((x) => x.trim())[1];
  const nrm = (x) => x.replace(/\s+/g, " ").trim();
  chk(LONG.length > 260, "fixture sentence is over the cap: " + LONG.length);
  // 1) left-click the long sentence: it is split, parts joined = full text, each <= 260, highlight stays on sentence 1 for all parts
  let page = await fresh(); await page.evaluate(() => document.documentElement.setAttribute("data-mock-auto-end", "150"));
  await page.evaluate(() => { window.__seen = []; setInterval(() => { const i = [...document.querySelectorAll("#text-view .sentence")].findIndex((e) => e.classList.contains("speaking")); const l = window.__seen; if (i >= 0 && l[l.length - 1] !== i) l.push(i); }, 20); });
  let p = await pointOf(page, 1, "committee", 2); await page.mouse.click(p.x, p.y, { button: "left" });
  await new Promise((r) => setTimeout(r, 2500));
  let sp = await spokenLog(page);
  const seen = await page.evaluate(() => window.__seen);
  chk(sp.length === 3, "2 parts + next sentence: " + sp.length + " " + JSON.stringify(sp.map((x) => x.length)));
  chk(sp.every((x) => x.length <= 260), "every utterance within 260");
  chk(nrm(sp.slice(0, -1).join(" ")).indexOf(nrm(LONG)) >= 0 || nrm(sp.join(" ")).indexOf(nrm(LONG)) >= 0, "long sentence text preserved exactly across its parts");
  chk(sp[0].endsWith(";") || sp[0].endsWith(","), "first part ends at a clause mark: " + JSON.stringify(sp[0].slice(-15)));
  chk(JSON.stringify(seen) === "[1,2]" || JSON.stringify(seen) === "[1,2]", "highlight sequence stays on sentence 1 for all parts, then 2: " + JSON.stringify(seen));
  chk(sp[sp.length - 1] === "The vote followed at noon.", "next sentence read whole after the parts");
  const dom = await page.evaluate(() => document.querySelectorAll("#text-view .sentence")[1].textContent);
  chk(nrm(dom) === nrm(LONG), "displayed sentence text unchanged");
  await page.close();
  // 2) right-click mid-word in the 2nd clause: starts at that word, rest of the sentence preserved exactly, then the next sentence
  page = await fresh(); await page.evaluate(() => document.documentElement.setAttribute("data-mock-auto-end", "150"));
  p = await pointOf(page, 1, "committee", 3); await page.mouse.click(p.x, p.y, { button: "right" });
  await new Promise((r) => setTimeout(r, 2500));
  sp = await spokenLog(page);
  const tail = LONG.slice(LONG.indexOf("committee"));
  chk(sp[0].startsWith("committee"), "first utterance starts at the clicked word: " + JSON.stringify(sp[0].slice(0, 30)));
  chk(nrm(sp.slice(0, -1).join(" ")) === nrm(tail), "rest of the sentence preserved exactly across the parts (tail " + tail.length + " chars, " + (sp.length - 1) + " parts)" + (tail.length > 260 ? "" : " NOT OVER CAP"));
  chk(tail.length > 260 && sp.length >= 3, "tail itself exceeds the cap so the split path runs"); chk(sp.every((x) => x.length <= 260) && sp[sp.length - 1] === "The vote followed at noon.", "cap kept, next sentence whole");
  await page.close();
  await browser.close();
  console.log(fail ? "LONG SENTENCE E2E FAIL " + fail : "LONG SENTENCE E2E PASS"); process.exit(fail ? 1 : 0);
})();
