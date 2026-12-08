/* Ruby glosses (rt/rp) are not read: page extraction (content/read-page.js) and the reader's HTML parser (shared/html-text.js). Chromium. */
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const puppeteer = require("puppeteer-core");
const EXT = path.resolve(__dirname, "..");
const CHROME = process.env.E2E_BROWSER || process.env.RA_CHROME;
const L = (n) => "Sentence number " + n + " is here to give the block enough text so the scorer keeps it in the page.";
const HTML = `<article><p>${L(1)}</p><p>日本の<ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp>字<rp>(</rp><rt>じ</rt><rp>)</rp></ruby>を読みます。${L(2)}</p><p>${L(3)}</p></article>`;
let fail = 0; const chk = (c, m) => { console.log(c ? "  ok:" : "  FAIL:", m); if (!c) fail++; };
(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu"] });
  const page = await b.newPage();
  await page.setContent("<html><body>" + HTML + "</body></html>");
  for (const f of ["shared/store.js", "shared/text.js", "shared/tts-engine.js", "content/read-page.js"]) await page.addScriptTag({ content: fs.readFileSync(path.join(EXT, f), "utf8") });
  const live = await page.evaluate(() => window.__readAloudExtract());
  chk(/日本の漢字を読みます/.test(live), "page extraction reads 漢字 without glosses (" + JSON.stringify(live.slice(0, 80)) + ")");
  chk(!/かん|じ\)|\(/.test(live.replace(/Sentence[^.]*\./g, "")), "no rt/rp text in page extraction");
  const vis = await page.evaluate(() => document.querySelector("rt").innerText.length > 0 && !document.querySelector("style[data-x]") && document.querySelectorAll("style").length === 0);
  chk(vis, "glosses stay visible on the page and the temporary style is removed");
  const page2 = await b.newPage();
  await page2.setContent("<html><body></body></html>");
  await page2.addScriptTag({ content: fs.readFileSync(path.join(EXT, "shared/html-text.js"), "utf8") });
  const file = await page2.evaluate((h) => window.RAHtml.htmlToText(h), "<html><body>" + HTML + "</body></html>");
  chk(/日本の漢字を読みます/.test(file) && !/かん|\(/.test(file), "HTML file parser drops rt/rp (" + JSON.stringify(String(file).slice(0, 80)) + ")");
  // Selection and read-from-here: capture the text handed to the splitter (speech itself is not needed).
  const page3 = await b.newPage();
  const EN = "This word is spelled <ruby>kanji<rp>(</rp><rt>KAN-JEE</rt><rp>)</rp></ruby> and it means characters here today.";
  await page3.setContent("<html><body><article><p>" + L(1) + "</p><p>" + EN + "</p><p>" + HTML.match(/<p>日本[^]*?<\/p>/)[0].slice(3, -4) + "</p><p>" + L(3) + "</p></article></body></html>");
  for (const f of ["shared/store.js", "shared/text.js", "shared/tts-engine.js", "content/read-page.js"]) await page3.addScriptTag({ content: fs.readFileSync(path.join(EXT, f), "utf8") });
  const got = await page3.evaluate(async () => {
    const seen = []; const orig = window.RAText.splitIntoSentences; window.RAText.splitIntoSentences = (t) => { seen.push(t); return []; };
    const out = {};
    const ps = document.querySelectorAll("p");
    const setPoint = (node, offset) => { window.__readAloudRC = { get: () => ({ node, offset }) }; };
    // 1) selection across the ruby paragraph
    const range = document.createRange(); range.selectNodeContents(ps[2]); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    seen.length = 0; await window.__readAloudMessage({ type: "READ_SELECTION", lang: "en-US" }); out.selection = seen[0] || "";
    sel.removeAllRanges();
    // 2) read from here, English: click inside "means"
    const walker = document.createTreeWalker(ps[1], NodeFilter.SHOW_TEXT); let n, tn = null; while ((n = walker.nextNode())) if (n.data.indexOf("it means") !== -1) tn = n;
    setPoint(tn, tn.data.indexOf("means") + 2);
    seen.length = 0; await window.__readAloudMessage({ type: "READ_FROM_POINT", lang: "en-US" }); out.fromEn = seen[0] || "";
    // 3) read from here, Japanese: click on the second base character
    const w2 = document.createTreeWalker(ps[2], NodeFilter.SHOW_TEXT); let jn = null; while ((n = w2.nextNode())) if (n.data === "字") jn = n;
    setPoint(jn, 0);
    seen.length = 0; await window.__readAloudMessage({ type: "READ_FROM_POINT", lang: "ja-JP" }); out.fromJa = seen[0] || "";
    window.RAText.splitIntoSentences = orig;
    return out;
  });
  chk(/日本の漢字を読みます/.test(got.selection) && !/かん|\(/.test(got.selection), "selection read has no glosses (" + JSON.stringify(got.selection.slice(0, 40)) + ")");
  chk(got.fromEn.startsWith("means characters here today.") && !/KAN-JEE/.test(got.fromEn), "read-from-here mid-word starts at 'means' (" + JSON.stringify(got.fromEn.slice(0, 40)) + ")");
  chk(got.fromJa.startsWith("日本の漢字を読みます") && !/かん|じ[(\n]/.test(got.fromJa.slice(0, 12)), "read-from-here on the second base: unspaced Japanese starts at the word start, no glosses (" + JSON.stringify(got.fromJa.slice(0, 30)) + ")");
  await b.close(); console.log(fail ? "RUBY FAIL" : "RUBY PASS"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL", e); process.exit(1); });
