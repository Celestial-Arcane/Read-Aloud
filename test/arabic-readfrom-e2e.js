/* Arabic right-click "read from this word" at narrow widths, MOCK speech (queueing + layout only, not audible).
 * Checks: first utterance = the selected word (logical start) to the end of its sentence, the rest of the
 * document whole through the last sentence, dimmed prefix, RTL, no horizontal overflow, screenshots. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require("puppeteer-core");
const EXT_DIR = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || require("node:child_process").execSync("ls -d " + os.homedir() + "/chromium/linux-*/chrome-linux/chrome").toString().trim();
const FIX = (n) => path.join(EXT_DIR, "test", "fixtures", n);
const MOCK = fs.readFileSync(FIX("mock-speech.js"), "utf8");
function extId(dir) { const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")); const hex = require("node:crypto").createHash("sha256").update(Buffer.from(m.key, "base64")).digest("hex").slice(0, 32); return hex.split("").map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "ra-arf-ext-"));
  for (const item of ["shared", "content", "popup", "reader", "icons", "vendor"]) fs.cpSync(path.join(EXT_DIR, item), path.join(dst, item), { recursive: true });
  fs.copyFileSync(path.join(EXT_DIR, "manifest.json"), path.join(dst, "manifest.json"));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--disable-features=DisableLoadExtensionCommandLineSwitch", `--load-extension=${dst}`, "--disable-extensions-except=" + dst, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "ra-arf-ud-"))}`] });
  const voices = JSON.stringify([{ name: "Ar", lang: "ar-SA", voiceURI: "Ar", localService: true, default: false }]);
  let fail = 0; const ck = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
  const sents = fs.readFileSync(FIX("sample-ar-long.txt"), "utf8").trim().split(/(?<=\.)\s+/);
  for (const w of [390, 320]) {
    const pg = await browser.newPage();
    await pg.evaluateOnNewDocument(MOCK);
    await pg.setViewport({ width: w, height: 700 });
    await pg.goto(`chrome-extension://${extId(dst)}/reader/reader.html`);
    await (await pg.$("#file-input")).uploadFile(FIX("sample-ar-long.txt"));
    await pg.waitForFunction(() => /^Loaded/.test(document.getElementById("progress").textContent), { timeout: 30000 });
    await pg.select("#language", "ar").catch(() => {}); await sleep(800);
    ck(await pg.evaluate(() => innerWidth) === w, `innerWidth ${w}`);
    await pg.evaluate(() => document.documentElement.setAttribute("data-mock-auto-end", "6"));
    ck(await pg.evaluate(() => getComputedStyle(document.getElementById("text-view")).direction) === "rtl", `@${w}: text view is rtl`);
    // Right-click the middle of the 2nd word of sentence 3 (logical order).
    const si = 2, words = sents[si].split(" "), word = words[1], at = sents[si].indexOf(word) , mid = Math.floor(word.length / 2);
    const pt = await pg.evaluate((si, at, mid) => { const span = document.querySelectorAll("#text-view .sentence")[si]; span.scrollIntoView({ block: "center" }); const tn = span.firstChild; const r = document.createRange(); r.setStart(tn, at + mid); r.setEnd(tn, at + mid + 1); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, si, at, mid);
    await pg.evaluate((y) => window.scrollBy(0, 0), 0);
    await pg.mouse.click(pt.x, pt.y, { button: "right" }); await sleep(900);
    const sp = await pg.evaluate(() => window.__mockSpeech.spoken.slice());
    ck(sp[0] === sents[si].slice(at), `@${w}: first utterance starts at the selected word: ${JSON.stringify(sp[0])}`);
    ck(JSON.stringify(sp.slice(1)) === JSON.stringify(sents.slice(si + 1)), `@${w}: the rest of the document is read whole to the last sentence (${sp.length - 1} of ${sents.length - si - 1})`);
    ck(!sp.some((s) => sents.slice(0, si).includes(s)), `@${w}: nothing before the selection is read`);
    const sk = await pg.evaluate(() => { const e = document.querySelector("#text-view .sentence .skipped"); return e ? { t: e.textContent, whole: e.parentElement.textContent, dir: getComputedStyle(e.parentElement).direction } : null; });
    ck(sk && sk.t === sents[si].slice(0, at) && sk.whole.trim() === sents[si], `@${w}: dimmed prefix is the text before the word, sentence text unchanged: ${JSON.stringify(sk && sk.t)}`);
    ck(sk && sk.dir === "rtl", `@${w}: highlighted sentence is rtl`);
    const ov = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ck(ov.sw <= ov.cw, `@${w}: no horizontal overflow (scrollWidth ${ov.sw}, clientWidth ${ov.cw})`);
    await pg.evaluate(() => document.querySelector("#text-view .sentence.partial")?.scrollIntoView({ block: "center" }));
    await pg.screenshot({ path: path.join(process.env.RA_OUT || "/tmp", "arf-" + w + ".png") });
    await pg.close();
  }

  // Edge cases: first word, last word of the last sentence, then a mixed Arabic/Latin + diacritics file.
  async function openFile(w, file) {
    const pg = await browser.newPage(); await pg.evaluateOnNewDocument(MOCK); await pg.setViewport({ width: w, height: 700 });
    await pg.goto(`chrome-extension://${extId(dst)}/reader/reader.html`); await (await pg.$("#file-input")).uploadFile(FIX(file));
    await pg.waitForFunction(() => /^Loaded/.test(document.getElementById("progress").textContent), { timeout: 30000 });
    await pg.select("#language", "ar").catch(() => {}); await sleep(800);
    await pg.evaluate(() => document.documentElement.setAttribute("data-mock-auto-end", "6")); return pg;
  }
  async function rc(pg, sents, si, wi, label, w) {
    const words = sents[si].split(" "); let at = 0; for (let k = 0; k < wi; k++) at += words[k].length + 1; const mid = Math.floor(words[wi].length / 2);
    await pg.evaluate(() => { window.__mockSpeech.spoken.length = 0; });
    const pt = await pg.evaluate((si, at, mid) => { const span = document.querySelectorAll("#text-view .sentence")[si]; span.scrollIntoView({ block: "center" }); const tn = span.firstChild; const r = document.createRange(); r.setStart(tn, at + mid); r.setEnd(tn, at + mid + 1); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, si, at, mid);
    await pg.mouse.click(pt.x, pt.y, { button: "right" }); await sleep(800);
    const sp = await pg.evaluate(() => window.__mockSpeech.spoken.slice());
    ck(sp[0] === sents[si].slice(at), `@${w} ${label}: first utterance ${JSON.stringify(sp[0])}`);
    ck(JSON.stringify(sp.slice(1)) === JSON.stringify(sents.slice(si + 1)), `@${w} ${label}: remaining ${sp.length - 1} of ${sents.length - si - 1} sentences whole`);
  }
  for (const w of [390, 320]) {
    let pg = await openFile(w, "sample-ar-long.txt");
    await rc(pg, sents, 3, 0, "first word of sentence 4", w);
    await rc(pg, sents, 5, sents[5].split(" ").length - 1, "last word of last sentence", w);
    await pg.close();
    const ms = fs.readFileSync(FIX("sample-ar-mixed.txt"), "utf8").trim().split(/(?<=\.)\s+/);
    pg = await openFile(w, "sample-ar-mixed.txt");
    await rc(pg, ms, 0, 3, "Latin word inside Arabic sentence", w);
    await rc(pg, ms, 1, 2, "diacritic word", w);
    await pg.screenshot({ path: path.join(process.env.RA_OUT || "/tmp", "arf-mixed-" + w + ".png") });
    await pg.close();
  }

  // Click on the trailing space after the last word of sentence 2: reading begins with sentence 3 whole.
  for (const w of [390, 320]) {
    const pg = await openFile(w, "sample-ar-long.txt");
    const info = await pg.evaluate(() => { const span = document.querySelectorAll("#text-view .sentence")[1]; const tn = span.firstChild; const n = tn.data.length; const trail = /\s$/.test(tn.data); if (!trail) return { trail }; span.scrollIntoView({ block: "center" }); const r = document.createRange(); r.setStart(tn, n - 1); r.setEnd(tn, n); const b = r.getBoundingClientRect(); return { trail, x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; });
    if (!info.trail) { console.log(`  UNTESTED @${w}: sentence span has no trailing space, click-after-last-word not exercised`); await pg.close(); continue; }
    await pg.mouse.click(info.x, info.y, { button: "right" }); await sleep(800);
    const sp = await pg.evaluate(() => window.__mockSpeech.spoken.slice());
    ck(sp[0] === sents[2] && JSON.stringify(sp.slice(1)) === JSON.stringify(sents.slice(3)), `@${w} right-click on trailing space (width ${Math.round(info.w)} px) starts at the next sentence whole: ${JSON.stringify(sp[0])} then ${sp.length - 1} more`);
    await pg.close();
  }
  await browser.close(); console.log(fail ? "ARABIC READ-FROM FAIL" : "ARABIC READ-FROM PASS (mock speech)"); process.exit(fail ? 1 : 0);
})();
