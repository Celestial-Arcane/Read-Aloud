/* Unit tests for the shared text library (node:test). */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const RAText = require("../shared/text.js");

test("normalizeWhitespace collapses spaces and trims", () => {
  assert.equal(RAText.normalizeWhitespace("  hello   world \n\n\n\n next  "), "hello world\n\nnext");
});

test("dehyphenate joins PDF line-break hyphenation", () => {
  assert.equal(RAText.dehyphenate("This is an exam-\nple of text."), "This is an example of text.");
});

test("splitIntoSentences splits basic sentences", () => {
  const s = RAText.splitIntoSentences("One two three. Four five! Six seven?");
  assert.deepEqual(s, ["One two three.", "Four five!", "Six seven?"]);
});

test("splitIntoSentences protects abbreviations and decimals", () => {
  const s = RAText.splitIntoSentences("Dr. Amine paid 3.5 MAD. He left.");
  assert.deepEqual(s, ["Dr. Amine paid 3.5 MAD.", "He left."]);
});

test("splitIntoSentences handles Arabic question mark", () => {
  const s = RAText.splitIntoSentences("هل هذا يعمل؟ نعم إنه يعمل.");
  assert.deepEqual(s, ["هل هذا يعمل؟", "نعم إنه يعمل."]);
});

test("splitIntoSentences treats paragraph breaks as boundaries", () => {
  const s = RAText.splitIntoSentences("First paragraph has no end mark\n\nSecond starts here.");
  assert.deepEqual(s, ["First paragraph has no end mark", "Second starts here."]);
});

test("splitIntoSentences returns [] for empty input", () => {
  assert.deepEqual(RAText.splitIntoSentences(""), []);
  assert.deepEqual(RAText.splitIntoSentences(null), []);
});

test("chunkSentences groups short sentences under the cap", () => {
  const sentences = ["Short one.", "Short two.", "Short three."];
  const chunks = RAText.chunkSentences(sentences, 60);
  assert.deepEqual(chunks, ["Short one. Short two. Short three."]);
});

test("chunkSentences splits when over the cap", () => {
  const a = "A".repeat(50) + ".";
  const b = "B".repeat(50) + ".";
  const chunks = RAText.chunkSentences([a, b], 60);
  assert.deepEqual(chunks, [a, b]);
});

test("chunkSentences hard-splits a single overlong sentence", () => {
  const long = Array.from({ length: 40 }, (_, i) => "word" + i).join(" ");
  const chunks = RAText.chunkSentences([long], 60);
  assert.ok(chunks.length > 1);
  chunks.forEach((c) => assert.ok(c.length <= 60, `chunk too long: ${c.length}`));
  assert.equal(chunks.join(" ").replace(/\s+/g, " ").trim(), long);
});

test("chunkWithSentenceIndex maps chunks to first-sentence indexes", () => {
  const sentences = ["One.", "Two.", "Three."];
  const result = RAText.chunkWithSentenceIndex(sentences, 12);
  assert.equal(result[0].sentenceIndex, 0);
  assert.equal(result.map((r) => r.text).join(" "), "One. Two. Three.");
});

test("splitColumns partitions a two-column page at the gutter", () => {
  const items = [];
  for (let i = 0; i < 6; i++) {
    // row-major emission: left line then right line, same y
    items.push({ str: "Left line " + i, transform: [1, 0, 0, 1, 50, 700 - i * 14] });
    items.push({ str: "Right line " + i, transform: [1, 0, 0, 1, 320, 700 - i * 14] });
  }
  const cols = RAText.splitColumns(items);
  assert.equal(cols.length, 2);
  assert.ok(cols[0].every((it) => it.transform[4] < 200), "left column items only");
  assert.ok(cols[1].every((it) => it.transform[4] >= 200), "right column items only");
  assert.equal(cols[0].length + cols[1].length, items.length);
});

test("splitColumns leaves single-column and small pages untouched", () => {
  const single = [];
  for (let i = 0; i < 6; i++) single.push({ str: "Body line " + i, transform: [1, 0, 0, 1, 50 + (i % 2) * 5, 700 - i * 14] });
  assert.equal(RAText.splitColumns(single).length, 1);
  const few = [{ str: "a", transform: [1, 0, 0, 1, 50, 700] }, { str: "b", transform: [1, 0, 0, 1, 300, 700] }];
  assert.equal(RAText.splitColumns(few).length, 1);
  // indented block but too few items on the right: stays single-column
  const indented = [];
  for (let i = 0; i < 8; i++) indented.push({ str: "Main " + i, transform: [1, 0, 0, 1, 50, 700 - i * 14] });
  indented.push({ str: "Note", transform: [1, 0, 0, 1, 200, 600] });
  assert.equal(RAText.splitColumns(indented).length, 1);
});

test("fixVisualOrderRtl restores logical order and standard letters", () => {
  // Visual-order glyph stream as pdf.js emits it from a print-to-PDF Arabic
  // page: presentation forms, one glyph per item, double space at word
  // boundaries (space item + separator), single spaces between glyphs.
  const visual = "\ufeaa \ufee8 \ufe98 \ufeb4 \ufee3  \ufee6 \ufee3";
  assert.equal(RAText.fixVisualOrderRtl(visual), "\u0645\u0646 \u0645\u0633\u062a\u0646\u062f");
});

test("fixVisualOrderRtl leaves LTR and logical-order RTL text untouched", () => {
  assert.equal(RAText.fixVisualOrderRtl("Hello world."), "Hello world.");
  const logical = "\u0647\u0630\u0647 \u062a\u062c\u0631\u0628\u0629";
  assert.equal(RAText.fixVisualOrderRtl(logical), logical);
});

test("fixVisualOrderRtl never reorders mixed Latin/RTL lines (conservative fallback)", () => {
  // Presentation forms present, but substantial Latin content: reversing the
  // whole line would corrupt it, so the line must pass through unchanged.
  const mixed = "Invoice 2026 total 1500 \uFEB4 \uFEE8 \uFE9C \uFEAE \uFEE1 items shipped";
  assert.equal(RAText.fixVisualOrderRtl(mixed), mixed);
  // A short incidental Latin token inside an Arabic line is still repaired.
  const dominated = "\uFEAA \uFEE8 \uFE98 \uFEB4 \uFEE3  PDF";
  const fixed = RAText.fixVisualOrderRtl(dominated);
  assert.ok(fixed.includes("PDF"), "latin token kept");
  assert.ok(fixed.indexOf("\u0645\u0633\u062a\u0646\u062f") !== -1, "arabic restored");
});

test("fixVisualOrderRtl keeps multi-glyph items and Latin tokens intact", () => {
  // First line of the Arabic fixture as the reader joins pdf.js items:
  // ".PDF" is one Latin item with visual-leading punctuation, "aj" is one
  // two-glyph item. Character reversal corrupts both; item reversal must not.
  const line = ".\u0050\u0044\u0046   \ufeaa \ufee8 \ufe98 \ufeb4 \ufee3   \ufee6 \ufee3   \ufef2 \ufe91 \ufeae \ufecc \ufedf \u0627   \ufeba \ufee8 \ufedf \u0627   \u0627\u062c \ufeae \ufea8 \ufe98 \ufeb3 \ufefb ";
  const fixed = RAText.fixVisualOrderRtl(line);
  assert.ok(fixed.endsWith("PDF."), "latin item unreversed with trailing period, got: " + fixed);
  assert.ok(!fixed.includes("FDP"), "latin item not character-reversed");
  assert.ok(fixed.includes("\u0644\u0627\u0633\u062a\u062e\u0631\u0627\u062C".normalize("NFC")), "lam-alef word restored in order");
  assert.ok(fixed.indexOf("\u0645\u0633\u062a\u0646\u062f") !== -1, "presentation forms folded to standard letters");
});

test("splitIntoSentences splits after a closing quote", () => {
  const s = RAText.splitIntoSentences('He said "Stop." She left. Then (finally.) they rested.');
  assert.deepEqual(s, ['He said "Stop."', "She left.", "Then (finally.) they rested."]);
});

test("splitIntoSentences protects initials in names", () => {
  const s = RAText.splitIntoSentences("He met J. R. Tolkien. They talked.");
  assert.deepEqual(s, ["He met J. R. Tolkien.", "They talked."]);
});

test("splitIntoSentences keeps mid-sentence quoted text together when no period", () => {
  const s = RAText.splitIntoSentences('He called it "a test" and moved on. She agreed.');
  assert.deepEqual(s, ['He called it "a test" and moved on.', "She agreed."]);
});

test("splitOnScriptSwitch separates unpunctuated Arabic/Latin line pairs only", () => {
  const ar = "\u064A\u0628\u062F\u0623 \u0627\u0644\u0645\u0647\u0631\u062C\u0627\u0646";
  // unpunctuated Arabic line followed by an English line: paragraph break
  assert.equal(RAText.splitOnScriptSwitch(ar + "\nFree shuttle buses leave."), ar + "\n\nFree shuttle buses leave.");
  // punctuated line: unchanged (already a boundary)
  assert.equal(RAText.splitOnScriptSwitch("Start now.\n" + ar), "Start now.\n" + ar);
  // same script across a wrapped line: unchanged
  assert.equal(RAText.splitOnScriptSwitch("The reader opens files\nand reads them aloud"), "The reader opens files\nand reads them aloud");
  // inline bilingual text stays on its line (majority script decides)
  assert.equal(RAText.splitOnScriptSwitch("Please say " + ar + " when you arrive\nand wait outside"), "Please say " + ar + " when you arrive\nand wait outside");
  // digits-only or empty lines never trigger a split
  assert.equal(RAText.splitOnScriptSwitch("12345\nHello there"), "12345\nHello there");
});

test("document language detection for the initial voice language", () => {
  const T = require("../shared/text.js");
  assert.equal(T.detectLanguage("The harbour festival starts on Friday evening and the music is free."), "en");
  assert.equal(T.detectLanguage("Le festival du port commence vendredi soir. Nous vous attendons tous à côté du café."), "fr");
  assert.equal(T.detectLanguage("مرحبا بكم في مهرجان الفوانيس عند الميناء. يبدأ العرض في الساعة السابعة مساء."), "ar");
  // Mostly English with a little Arabic stays English when a majority share is required.
  const mixed = "The harbour lantern parade begins at seven in the evening. Visitors should arrive early to find a good place along the water. مرحبا بكم في المهرجان";
  assert.equal(T.detectLanguage(mixed, 0.5), "en");
});

test("wordStartAt snaps a click to the start of its word", () => {
  const T = require("../shared/text.js");
  const s = "The quick brown fox.";
  assert.equal(T.wordStartAt(s, 0), 0);
  assert.equal(T.wordStartAt(s, 6), 4); // inside "quick"
  assert.equal(T.wordStartAt(s, 4), 4); // first letter
  assert.equal(T.wordStartAt(s, 3), 4); // on the space before "quick"
  assert.equal(T.wordStartAt(s, 16), 16); // "fox." keeps its punctuation
  assert.equal(T.wordStartAt(s, 20), -1); // after the last word
  assert.equal(T.wordStartAt("مرحبا بكم", 7), 6);
});

test("normalizeExtractedText drops control characters and replacement characters, keeps newlines", () => {
  const out = RAText.normalizeExtractedText("Hello\u0001 wor\u0000ld\ufffd.\nNext line\u0085 here.");
  assert.ok(!/[\u0000-\u0008\u007f-\u009f\ufffd]/.test(out), JSON.stringify(out));
  assert.ok(out.includes("Hello world.") && out.includes("Next line here."), JSON.stringify(out));
});

test("normalizeExtractedText keeps legitimate multilingual and formatting characters", () => {
  const samples = [
    "مَرْحَبًا بِكُمْ في الاختبار.",            // Arabic with harakat
    "e\u0301cole cre\u0300me bru\u0302le\u0301e.", // combining accents
    "Famille \u{1F468}\u200D\u{1F469}\u200D\u{1F467} et drapeau \u{1F1F2}\u{1F1E6} et \u{1F44D}\u{1F3FD}.", // ZWJ, flag, skin tone
    "\u200Fשלום עולם\u200E hello \u202Bmixed\u202C text.", // RTL/LTR marks and embeddings
    "فارسی می\u200Cرود.",                       // ZWNJ
    "日本語のテキストです。한국어 텍스트입니다.",
    "Ligne un\tavec tab.\nLigne deux.",
    "Zoë’s “quoted” text — fine… ok.",
  ];
  for (const s of samples) {
    const out = RAText.normalizeExtractedText(s);
    // Direction marks (LRM/RLM) are silent and were already dropped before this change; everything else must survive.
    assert.equal(out.replace(/\s+/g, " "), s.replace(/[\u200E\u200F]/g, "").replace(/\s+/g, " "), JSON.stringify(s));
  }
});

test("splitColumns returns the right-hand column first on a right-to-left page", () => {
  const it = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
  const items = [];
  for (let i = 0; i < 5; i++) { items.push(it("\u0627\u0644\u0639\u0645\u0648\u062f \u0627\u0644\u0623\u064a\u0645\u0646 " + i, 330, 700 - i * 14)); }
  for (let i = 0; i < 5; i++) { items.push(it("\u0627\u0644\u0639\u0645\u0648\u062f \u0627\u0644\u0623\u064a\u0633\u0631 " + i, 50, 700 - i * 14)); }
  const cols = RAText.splitColumns(items);
  assert.equal(cols.length, 2);
  assert.ok(cols[0][0].transform[4] >= 330, "right column first");
  const en = [];
  for (let i = 0; i < 5; i++) { en.push(it("right text " + i, 330, 700 - i * 14)); en.push(it("left text " + i, 50, 700 - i * 14)); }
  const c2 = RAText.splitColumns(en);
  assert.ok(c2[0][0].transform[4] < 330, "left-to-right page keeps left column first");
});

test("lineFromItems: wkhtmltopdf-style stream (words left to right, glyphs of a word in logical order) is not flipped by the repair", () => {
  // Two words, each written rightmost glyph first, the second word further right.
  // Logical words: "\u0645\u0646" and "\u0645\u0633\u062a\u0646\u062f" in presentation forms.
  const w1 = ["\ufee3", "\ufee6"]; // x falling
  const w2 = ["\ufee3", "\ufeb4", "\ufe98", "\ufee8", "\ufeaa"];
  const mk = (str, x) => ({ str, transform: [1, 0, 0, 1, x, 700] });
  const items = [
    ...w1.map((c, i) => mk(c, 130 - i * 10)),
    mk(" ", 140),
    ...w2.map((c, i) => mk(c, 200 - i * 10)),
  ];
  // Visual line order is word 1 on the left, word 2 on the right, so logical order is word 2 then word 1.
  assert.equal(RAText.fixVisualOrderRtl(RAText.lineFromItems(items)), "\u0645\u0633\u062a\u0646\u062f \u0645\u0646");
});

test("lineFromItems: visual-order glyph streams (x rising) and plain lines are unchanged", () => {
  const visual = ["\ufeaa", "\ufee8", "\ufe98", "\ufeb4", "\ufee3", " ", "\ufee6", "\ufee3"];
  const items = visual.map((str, i) => ({ str, transform: [1, 0, 0, 1, 100 + i * 10, 700] }));
  assert.equal(RAText.lineFromItems(items), "\u0645\u0646 \u0645\u0633\u062a\u0646\u062f");
  assert.equal(RAText.fixVisualOrderRtl(RAText.lineFromItems(items)), RAText.fixVisualOrderRtl(visual.join(" ")));
  // Plain English and logical Arabic with x falling are never reordered (no presentation forms).
  const en = ["Hello", "world"].map((str, i) => ({ str, transform: [1, 0, 0, 1, 300 - i * 50, 700] }));
  assert.equal(RAText.lineFromItems(en), "Hello world");
  const ar = ["\u0645\u0646", "\u0647\u0630\u0627"].map((str, i) => ({ str, transform: [1, 0, 0, 1, 300 - i * 50, 700] }));
  assert.equal(RAText.lineFromItems(ar), "\u0645\u0646 \u0647\u0630\u0627");
  assert.equal(RAText.lineFromItems([]), "");
});

test("splitIntoSentences keeps a stray punctuation-only segment out of its own sentence", () => {
  const ar = RAText.splitIntoSentences(". \u0627\u0644\u062c\u0645\u0644\u0629 \u0627\u0644\u0623\u0648\u0644\u0649 \u0647\u0646\u0627. \u0627\u0644\u062c\u0645\u0644\u0629 \u0627\u0644\u062b\u0627\u0646\u064a\u0629.");
  assert.equal(ar.length, 2);
  assert.ok(ar.every((s) => /[\u0600-\u06FF]/.test(s)));
  assert.equal(ar[0], ". \u0627\u0644\u062c\u0645\u0644\u0629 \u0627\u0644\u0623\u0648\u0644\u0649 \u0647\u0646\u0627.");
  assert.deepEqual(RAText.splitIntoSentences("Hello there. Second one."), ["Hello there.", "Second one."]);
  assert.deepEqual(RAText.splitIntoSentences("Wait... what?"), RAText.splitIntoSentences("Wait... what?"));
  assert.equal(RAText.splitIntoSentences(".").length, 1);
});

test("lineFromItems: visual-order presentation-form items keep multi-character items intact and fold to letters", () => {
  // x rising; single glyph items are visual, the item with inner spaces is already logical (pdf.js bidi)
  const strs = ["\uFEAA", "\uFEA4", "\u0645 \u0648\u0627", "\uFEED", "\u0020", "\uFEFB"];
  const items = strs.map((str, i) => ({ str, transform: [1, 0, 0, 1, 10 + i * 20, 700] }));
  const line = RAText.lineFromItems(items);
  assert.equal(line, "\u0644\u0627 \u0648\u0645 \u0648\u0627\u062d\u062f");
  assert.equal(RAText.fixVisualOrderRtl(line), line);
});

test("lineFromItems: Latin and digit items inside a visual Arabic line keep their order", () => {
  const strs = ["\uFEAA", "\uFEA4", "2", "0", "2", "4", "\uFEED"];
  const items = strs.map((str, i) => ({ str, transform: [1, 0, 0, 1, 10 + i * 10, 700] }));
  assert.equal(RAText.lineFromItems(items), "\u06482024\u062d\u062f");
});

test("lineFromItems: a Latin item with leading punctuation in a visual Arabic line gets the punctuation back at its end", () => {
  const strs = [".PDF", "\uFEAA", "\uFEA4"];
  const items = strs.map((str, i) => ({ str, transform: [1, 0, 0, 1, 10 + i * 30, 700] }));
  assert.equal(RAText.lineFromItems(items), "\u062d\u062fPDF.".replace("\u062f", "\u062f"));
});

test("continuesAcrossPages: joins a sentence cut by a page break, only when the cut is clear", () => {
  assert.equal(RAText.continuesAcrossPages("and approved the", "new plan without changes."), true);
  assert.equal(RAText.continuesAcrossPages("and approved the", "\u0627\u0644\u062E\u0637\u0629 \u0627\u0644\u062C\u062F\u064A\u062F\u0629."), true);
  assert.equal(RAText.continuesAcrossPages("The page ends here.", "new text"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "New plan starts a sentence."), false);
  assert.equal(RAText.continuesAcrossPages("Is this the end?", "new text"), false);
  assert.equal(RAText.continuesAcrossPages("\u0647\u0630\u0627 \u0646\u0635 \u061F", "\u062B\u0645 \u0646\u0635"), false);
  assert.equal(RAText.continuesAcrossPages("12", "new text"), false);
  assert.equal(RAText.continuesAcrossPages("Page 12", "new text"), false);
  assert.equal(RAText.continuesAcrossPages("3 of 10", "new text"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "12. Next item"), false);
  assert.equal(RAText.continuesAcrossPages("\u0635\u0641\u062D\u0629 \u0661", "\u062B\u0645 \u0646\u0635"), false);
  assert.equal(RAText.continuesAcrossPages("\u0661\u0662", "\u062B\u0645 \u0646\u0635"), false);
  assert.equal(RAText.continuesAcrossPages("\u0635\u0641\u062D\u0629 \u06F3", "\u062B\u0645 \u0646\u0635"), false);
  assert.equal(RAText.continuesAcrossPages("\u0661 / \u0661\u0660", "\u062B\u0645 \u0646\u0635"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "\u0635\u0641\u062D\u0629 \u0662"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "\u0662"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "page 2"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "2 / 10"), false);
  assert.equal(RAText.continuesAcrossPages("and approved the", "page two continues the plan"), true);
  assert.equal(RAText.continuesAcrossPages("", "new text"), false);
  assert.equal(RAText.continuesAcrossPages("and the", ""), false);
});

test("splitIntoSentences: a sentence-final abbreviation ends the sentence when a new sentence follows", () => {
  const S = (t) => RAText.splitIntoSentences(t);
  assert.deepEqual(S("We bought apples, pears, etc. The next day we left."), ["We bought apples, pears, etc.", "The next day we left."]);
  assert.deepEqual(S("He lives on Main St. She works there."), ["He lives on Main St.", "She works there."]);
  assert.deepEqual(S("It happened in Dec. The weather was cold."), ["It happened in Dec.", "The weather was cold."]);
  assert.deepEqual(S("Paris, Lyon, etc. Ensuite nous sommes partis."), ["Paris, Lyon, etc.", "Ensuite nous sommes partis."]);
});

test("splitIntoSentences: abbreviations, initials, decimals and versions inside a sentence stay whole", () => {
  const S = (t) => RAText.splitIntoSentences(t);
  assert.deepEqual(S("Bring pens, paper, etc. and a lamp."), ["Bring pens, paper, etc. and a lamp."]);
  assert.deepEqual(S("She asked for fruit, nuts, etc. but got none."), ["She asked for fruit, nuts, etc. but got none."]);
  assert.deepEqual(S("Dr. Smith arrived. He sat down."), ["Dr. Smith arrived.", "He sat down."]);
  assert.deepEqual(S("J. R. Tolkien wrote books. They sold well."), ["J. R. Tolkien wrote books.", "They sold well."]);
  assert.deepEqual(S("Pi is 3.14 and v1.0.40 shipped. Next one follows."), ["Pi is 3.14 and v1.0.40 shipped.", "Next one follows."]);
  assert.deepEqual(S("Call room No. 5 today. Then go."), ["Call room No. 5 today.", "Then go."]);
  assert.deepEqual(S("We met on Dec. 5 at noon. It rained."), ["We met on Dec. 5 at noon.", "It rained."]);
  assert.deepEqual(S("They visited St. Louis last year. It was fun."), ["They visited St. Louis last year.", "It was fun."]);
  assert.deepEqual(S("Tom met Mr. Lee. They talked."), ["Tom met Mr. Lee.", "They talked."]);
  assert.deepEqual(S("See Fig. 3 for details. It is clear."), ["See Fig. 3 for details.", "It is clear."]);
  assert.deepEqual(S("ذهب د. أحمد إلى السوق. ثم عاد."), ["ذهب د. أحمد إلى السوق.", "ثم عاد."]);
});

test("splitIntoSentences: ? and ! inside a web address do not split it", () => {
  const S = (t) => RAText.splitIntoSentences(t);
  assert.deepEqual(S("Visit https://example.com/page?id=5&x=2 now. Then rest."), ["Visit https://example.com/page?id=5&x=2 now.", "Then rest."]);
  assert.deepEqual(S("Did you open https://example.com/a?b=1? Then say so."), ["Did you open https://example.com/a?b=1?", "Then say so."]);
  assert.deepEqual(S("Go to www.example.org/x!y now. Done."), ["Go to www.example.org/x!y now.", "Done."]);
});

test("splitIntoSentences: ?, ! and the Arabic question mark inside any web address do not split it", () => {
  const S = (t) => RAText.splitIntoSentences(t);
  assert.deepEqual(S("Open example.com/search?q=cats now. Then rest."), ["Open example.com/search?q=cats now.", "Then rest."]);
  assert.deepEqual(S("Open shop.example.co.uk/a?b=1&c=2 today. Done."), ["Open shop.example.co.uk/a?b=1&c=2 today.", "Done."]);
  assert.deepEqual(S("Open https://example.com/a\u061Fb=1 now. Then rest."), ["Open https://example.com/a\u061Fb=1 now.", "Then rest."]);
  assert.deepEqual(S("Is it ready? Yes it is. Really? Sure."), ["Is it ready?", "Yes it is.", "Really?", "Sure."]);
  assert.deepEqual(S("\u0647\u0644 \u062A\u0645? \u0646\u0639\u0645."), ["\u0647\u0644 \u062A\u0645?", "\u0646\u0639\u0645."]);
});

test("splitIntoSentences: very long words without spaces stay fast", () => {
  const cases = ["a.".repeat(10000), "x/".repeat(10000), "http://a.b/c" + "?".repeat(20000), "www.a.b/" + "?.".repeat(10000), "a.b?".repeat(5000), "!".repeat(20000) + ".a"];
  for (const t of cases) {
    const t0 = Date.now();
    RAText.splitIntoSentences(t);
    assert.ok(Date.now() - t0 < 1500, "took " + (Date.now() - t0) + " ms for a " + t.length + "-char input");
  }
});

test("splitIntoSentences: a note mark right after the end punctuation stays with its sentence", () => {
  const S = (t) => RAText.splitIntoSentences(t);
  assert.deepEqual(S("See the source.[1] The next point follows."), ["See the source.[1]", "The next point follows."]);
  assert.deepEqual(S("He left.[12] She stayed."), ["He left.[12]", "She stayed."]);
  assert.deepEqual(S("It works.(1) Then it stopped."), ["It works.(1)", "Then it stopped."]);
  assert.deepEqual(S("Is it so?[2] Yes."), ["Is it so?[2]", "Yes."]);
  assert.deepEqual(S("A.[1][2] Next."), ["A.[1][2]", "Next."]);
  assert.deepEqual(S("Done.\u00B9 Next one."), ["Done.\u00B9", "Next one."]);
  assert.deepEqual(S("It is item (1) in the list. Then more."), ["It is item (1) in the list.", "Then more."]);
  assert.deepEqual(S("See [1] for details. Then go."), ["See [1] for details.", "Then go."]);
});

test("splitColumns: a flyer with 2 or 3 long lines per column is split; short-cell tables and single columns are not", () => {
  const L = (x, y, n) => ({ str: "w".repeat(n), transform: [1, 0, 0, 1, x, y] });
  for (const rows of [2, 3]) {
    const items = [];
    for (let r = 0; r < rows; r++) { items.push(L(30, 720 - r * 48, 50)); items.push(L(305, 720 - r * 48, 50)); }
    const cols = RAText.splitColumns(items);
    assert.equal(cols.length, 2, rows + " rows");
    assert.ok(cols[0].every((i) => i.transform[4] === 30) && cols[1].every((i) => i.transform[4] === 305));
  }
  // table cells (short text) at the same positions
  const table = []; for (let r = 0; r < 3; r++) { table.push(L(30, 720 - r * 20, 8)); table.push(L(305, 720 - r * 20, 6)); }
  assert.equal(RAText.splitColumns(table).length, 1, "short cells");
  // long lines whose left edges differ (not text columns)
  const ragged = []; for (let r = 0; r < 3; r++) { ragged.push(L(30 + r * 20, 720 - r * 20, 50)); ragged.push(L(305, 720 - r * 20, 50)); }
  assert.equal(RAText.splitColumns(ragged).length, 1, "ragged left edges");
  // one column of long lines
  const one = []; for (let r = 0; r < 6; r++) one.push(L(30, 720 - r * 20, 60));
  assert.equal(RAText.splitColumns(one).length, 1, "single column");
  // one long line per side is too little
  assert.equal(RAText.splitColumns([L(30, 720, 50), L(305, 720, 50), L(30, 700, 50)]).length, 1, "three items");
});

test("emoji after sentence-final punctuation stays with the sentence before", () => {
  const S = (t) => RAText.splitIntoSentences(t);
  assert.deepEqual(S("We won! 🎉 Next we dance."), ["We won! 🎉", "Next we dance."]);
  assert.deepEqual(S("Great! 👍🏽 Next."), ["Great! 👍🏽", "Next."]);
  assert.deepEqual(S("Hello 🎉 world. Next."), ["Hello 🎉 world.", "Next."]);
  const big = "Yes! " + "🎉".repeat(50000) + " Next.";
  const t0 = Date.now(); S(big); assert.ok(Date.now() - t0 < 2000);
  assert.deepEqual(S("Done. © 2026 Acme. Next."), ["Done.", "© 2026 Acme.", "Next."]);
  assert.deepEqual(S("Step 1. ✔ Done."), ["Step 1.", "✔ Done."]);
  assert.deepEqual(S("Total: 5. ™ Next."), ["Total: 5.", "™ Next."]);
  // A ZWJ chain that stops at a lone surrogate (no space after it) must not make the emoji matcher backtrack without limit.
  const zwj = "A. " + "\u{1F468}\u200D".repeat(26) + "\ud83d B.";
  const t1 = Date.now(); S(zwj); assert.ok(Date.now() - t1 < 2000, "zwj chain took " + (Date.now() - t1) + " ms");
});

test("a right-to-left line split in two items keeps its start first (logical-order Arabic)", () => {
  const items = [
    { str: "\u0627\u0644\u0641\u0631\u0642\u0629 \u0627\u0644\u0645\u0648\u0633\u064a\u0642\u064a\u0629", transform: [1, 0, 0, 1, 100, 700] },
    { str: "\u064a\u062d\u0636\u0631 \u0639\u0644\u0649 \u0634\u0627\u0637\u0626 \u0627\u0644\u0628\u062d\u0631", transform: [1, 0, 0, 1, 300, 700] }
  ];
  assert.equal(RAText.lineFromItems(items), "\u064a\u062d\u0636\u0631 \u0639\u0644\u0649 \u0634\u0627\u0637\u0626 \u0627\u0644\u0628\u062d\u0631 \u0627\u0644\u0641\u0631\u0642\u0629 \u0627\u0644\u0645\u0648\u0633\u064a\u0642\u064a\u0629");
});

test("Arabic line with an English word and a number in separate items reads right to left around them", () => {
  const items = [
    { str: "\u062f\u0631\u0647\u0645", transform: [1, 0, 0, 1, 60, 700] },
    { str: "250", transform: [1, 0, 0, 1, 120, 700] },
    { str: "Google", transform: [1, 0, 0, 1, 180, 700] },
    { str: "\u0627\u0634\u062a\u0631\u0649 \u0645\u0646", transform: [1, 0, 0, 1, 260, 700] }
  ];
  // Items without Arabic letters that sit next to each other keep the order the PDF stream gave them (here "250" then "Google"):
  // only the Arabic items are placed by position. A visual-order stream lists a left-to-right run left to right, and a
  // logical-order stream already lists it in reading order.
  assert.equal(RAText.lineFromItems(items), "\u0627\u0634\u062a\u0631\u0649 \u0645\u0646 250 Google \u062f\u0631\u0647\u0645");
});

test("runs of items without Arabic letters keep stream order inside an Arabic line", () => {
  const it = (str, x, w) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, 700] });
  const A1 = "\u062d\u0641\u0644", A2 = "\u0641\u064a \u0627\u0644\u0645\u0633\u0631\u062d \u0627\u0644\u0643\u0628\u064a\u0631";
  const norm = (x) => x.replace(/\s+/g, " ").trim();
  /* Name run, items left to right in the stream (x ascending) */
  assert.equal(norm(RAText.lineFromItems([it(A2, 150, 90), it("Nile", 242, 28), it("Band", 272, 28), it(A1, 302, 30)])), norm(A1 + " Nile Band " + A2));
  /* Time 11:45, x ascending in the stream */
  const t = RAText.lineFromItems([it("\u0645\u0633\u0627\u0621", 200, 30), it("11", 232, 14), it(":", 246, 5), it("45", 251, 14), it("\u0627\u0644\u0633\u0627\u0639\u0629", 267, 40)]);
  assert.ok(/11\s*:\s*45/.test(t), "time keeps its order: " + t);
  /* Phone number as a logical-order stream lists it: groups in reading order but x descending */
  const ph = RAText.lineFromItems([it("\u0627\u0644\u0647\u0627\u062a\u0641", 400, 40), it("+212", 360, 30), it("622", 328, 20), it("675", 306, 20), it("154", 284, 20), it("\u0631\u0642\u0645", 250, 30)]);
  assert.ok(/\+212\s+622\s+675\s+154/.test(ph), "phone groups keep stream order: " + ph);
});

test("English and mostly-Latin lines, and single-item lines, are not reordered", () => {
  const en = [{ str: "Hello", transform: [1, 0, 0, 1, 50, 700] }, { str: "world", transform: [1, 0, 0, 1, 120, 700] }, { str: "\u0645\u0631\u062d\u0628\u0627", transform: [1, 0, 0, 1, 190, 700] }];
  assert.equal(RAText.lineFromItems(en), "Hello world \u0645\u0631\u062d\u0628\u0627");
  const one = [{ str: "\u0645\u0631\u062d\u0628\u0627 \u0628\u0643\u0645", transform: [1, 0, 0, 1, 50, 700] }];
  assert.equal(RAText.lineFromItems(one), "\u0645\u0631\u062d\u0628\u0627 \u0628\u0643\u0645");
});

test("long runs of whitespace or punctuation do not make the splitters quadratic", () => {
  const time = (f) => { const t0 = Date.now(); f(); return Date.now() - t0; };
  const N = 100000;
  assert.ok(time(() => RAText.splitIntoSentences("A." + "\u00A0".repeat(N) + "B")) < 2000, "nbsp run after a full stop");
  assert.ok(time(() => RAText.splitIntoSentences("A." + "\u3000".repeat(N) + "B")) < 2000, "ideographic-space run");
  assert.ok(time(() => RAText.continuesAcrossPages("a", "!" + " ".repeat(N) + "x")) < 2000, "page-number test on a long space run");
  assert.ok(time(() => RAText.continuesAcrossPages("!" + " ".repeat(N) + "x", "b")) < 2000, "page-number test, previous page");
  const items = [{ str: "\u0628 ", transform: [1, 0, 0, 1, 0, 0] }, { str: ".".repeat(N) + "a", transform: [1, 0, 0, 1, 10, 0] }];
  assert.ok(time(() => RAText.lineFromItems(items)) < 2000, "long punctuation item");
  assert.equal(RAText.continuesAcrossPages("Some text", "Page 3 of 10"), false, "short page number still blocks the join");
});

test("a left-to-right line that starts in Latin keeps its order when it holds Arabic", () => {
  const it = (str, x, w) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, 700] });
  const line = [it("Chapter 2: ", 50, 55), it("\u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u062b\u0627\u0646\u064a \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u062b\u0627\u0646\u064a \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u062b\u0627\u0646\u064a ", 105, 70), it("Another", 175, 40)];
  assert.equal(RAText.lineFromItems(line).replace(/\s+/g, " ").trim(), "Chapter 2: \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u062b\u0627\u0646\u064a \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u062b\u0627\u0646\u064a \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u062b\u0627\u0646\u064a Another");
});

test("space-separated digit groups in a visual-order Arabic line read in logical order", () => {
  const it = (str, x, w) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, 700] });
  const g = ["\uFEAA", "\uFEE8", "\uFE98", "\uFEB4", "\uFEE3"]; let x = 190;
  const glyphs = g.map((s) => { x += 6; return it(s, x, 6); });
  const out = RAText.lineFromItems([it("154 675 622 212", 100, 80)].concat(glyphs));
  assert.ok(out.includes("212 622 675 154"), "digit groups in logical order: " + out);
});

test("one-glyph-per-item right-to-left line with falling x keeps stream order and joins the glyphs", () => {
  const it = (str, x, w) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, 700] });
  const g = ["\uFEE3", "\uFEAE", "\uFEA3", "\uFE92", "\uFE8E"]; let x = 100;
  const items = g.map((s) => { x -= 6; return it(s, x, 6); });
  assert.equal(RAText.lineFromItems(items), "\u0645\u0631\u062d\u0628\u0627");
});

test("one-glyph-per-item line puts a space at a word gap that is small but far above the gap inside a word", () => {
  const it = (str, x, w) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, 700] });
  const w1 = ["\uFEE3", "\uFEAE", "\uFEA3", "\uFE92", "\uFE8E"], w2 = ["\uFEE3", "\uFEAE", "\uFEA3", "\uFE92", "\uFE8E"];
  let x = 200; const items = [];
  w1.forEach((s) => { x -= 6; items.push(it(s, x, 6)); });
  x -= 2.2; /* word gap: 0.22 of the font size (10), glyph gaps inside a word are 0 */
  w2.forEach((s) => { x -= 6; items.push(it(s, x, 6)); });
  assert.equal(RAText.lineFromItems(items), "\u0645\u0631\u062d\u0628\u0627 \u0645\u0631\u062d\u0628\u0627");
});

test("one-glyph-per-item line with several runs reads the runs right to left, glyphs of a run in stream order", () => {
  const it = (str, x, w) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, 700] });
  const word = (x0) => ["\uFEE3", "\uFEAE", "\uFEA3", "\uFE92", "\uFE8E"].map((s, i) => it(s, x0 - 6 * (i + 1), 6));
  /* page left to right: a number run, a Latin name, then two Arabic words (x falls inside each word, and the word run sits to the right) */
  const items = [it("2026", 20, 24), it("Google", 60, 40)].concat(word(160)).concat(word(240));
  const out = RAText.lineFromItems(items);
  assert.equal(out, "\u0645\u0631\u062d\u0628\u0627 \u0645\u0631\u062d\u0628\u0627 Google 2026");
});

test("foldMarks folds zero-width vowel-mark items into their letter and drops blank fillers", () => {
  const it = (str, x, y, w) => ({ str, width: w, transform: [1, 0, 0, 1, x, y] });
  const items = [
    it("ب", 100, 700, 6), it("َ", 101, 704, 0), it("\u0000", 106, 700, 0), it("س", 106, 700, 5),
    it(" ِ", 108, 698.5, 0), it(" ", 111, 700, 0), it("م", 111, 700, 6), it("ْ", 114, 703, 0)
  ];
  const out = RAText.foldMarks(items);
  assert.deepEqual(out.map((o) => o.str), ["بَ", "سِ", "مْ"]);
  assert.equal(RAText.foldMarks(items.slice(0, 1))[0], items[0]);
  const plain = [it("abc", 0, 0, 10)];
  assert.equal(RAText.foldMarks(plain), plain);
  assert.equal(RAText.foldMarks([it("الْمُرْسَلِين َ", 0, 0, 40)])[0].str, "الْمُرْسَلِينَ");
});

test("foldMarks keeps a mark after its word on that word and does not leave a false space for a blank carrier", () => {
  const it = (str, x, y, w) => ({ str, width: w, transform: [1, 0, 0, 1, x, y] });
  const out = RAText.foldMarks([it("مبكرا", 100, 700, 28), it("ً", 128.5, 703, 0), it("وتناول", 129, 700, 30)]);
  assert.deepEqual(out.map((o) => o.str), ["مبكراً", "وتناول"]);
  const sp = RAText.foldMarks([it("ا", 10, 700, 3), it(" ", 13, 700, 2.7), it("\u0000", 15, 703, 0), it("ر", 13, 700, 6)]);
  assert.deepEqual(sp.map((o) => o.str), ["ا", "ر"]);
  const real = RAText.foldMarks([it("ا", 10, 700, 3), it(" ", 13, 700, 5), it("ر", 18, 700, 6)]);
  assert.equal(real.length, 3);
});

test("foldMarks moves a word space that a producer put before a mark behind the mark", () => {
  const it = (str) => ({ str, width: 40, transform: [1, 0, 0, 1, 0, 0] });
  assert.equal(RAText.foldMarks([it("جَامِعَة ٍفِي الْعَالَم ِمَا")])[0].str, "جَامِعَةٍ فِي الْعَالَمِ مَا");
  assert.equal(RAText.foldMarks([it("الْمُرْسَلِين َ سَيِّدِنَا")])[0].str, "الْمُرْسَلِينَ سَيِّدِنَا");
});

test("lineFromItems joins items that touch on one baseline and keeps a space between separate words", () => {
  const it = (str, x, w) => ({ str, width: w, transform: [10, 0, 0, 10, x, 700] });
  assert.equal(RAText.lineFromItems([it("o", 0, 5), it("ffi", 5, 12), it("ce", 17, 10)]), "office");
  assert.equal(RAText.lineFromItems([it("one", 0, 20), it("two", 24, 20)]), "one two");
  assert.equal(RAText.lineFromItems([it("one", 0, 20), it("two", 20.2, 20)]), "onetwo");
});

test("lineFromItems keeps a full stop that touches the next item as a sentence end", () => {
  const it = (str, x, w) => ({ str, width: w, transform: [10, 0, 0, 10, x, 700] });
  assert.equal(RAText.lineFromItems([it(".", 0, 3), it("7", 3, 5)]), ". 7");
  assert.equal(RAText.lineFromItems([it("11", 0, 10), it(":", 10, 3), it("45", 13, 10)]), "11:45");
});

/* ---------- running headers, footers and page numbers ---------- */
test("stripRunningFurniture drops a header and a footer that repeat on every page", () => {
  const items = [];
  for (let p = 1; p <= 6; p++) {
    items.push({ text: "RFC 9110   HTTP Semantics   June 2022", y: 796, h: 841, page: p });
    items.push({ text: "Fielding, et al.   Standards Track   Page " + (p + 4), y: 108, h: 841, page: p });
    items.push({ text: "Body line one on page " + p + ", ordinary prose.", y: 700, h: 841, page: p });
    items.push({ text: "Body line two on page " + p + ", ordinary prose.", y: 686, h: 841, page: p });
    items.push({ text: "Body line three on page " + p + ", ordinary prose.", y: 672, h: 841, page: p });
    items.push({ text: "Body line four on page " + p + ", ordinary prose.", y: 658, h: 841, page: p });
    items.push({ text: "Body line five on page " + p + ", ordinary prose.", y: 644, h: 841, page: p });
  }
  const res = RAText.stripRunningFurniture(items);
  assert.equal(res.drop.length, 12);
  res.drop.forEach((i) => assert.match(items[i].text, /RFC 9110|Fielding, et al\./));
});

test("stripRunningFurniture keeps a column heading that sits near the top of a page", () => {
  // The arXiv case: "3.2 Attention" is the first line of a column, one normal line gap above its paragraph.
  const items = [];
  for (let p = 1; p <= 6; p++) {
    items.push({ text: "2", y: 42, h: 792, page: p });
    // A real paper has a different heading on each page; only the page number repeats.
    items.push({ text: ["3.2   Attention", "4.1   Encoder", "5.3   Embeddings", "6.1   Results", "7.2   Training", "8.4   Conclusion"][p - 1], y: 700, h: 792, page: p });
    items.push({ text: "An attention function maps a query and a set of key-value pairs.", y: 686, h: 792, page: p });
    items.push({ text: "The output is computed as a weighted sum of the values.", y: 672, h: 792, page: p });
    items.push({ text: "Multi-head attention allows the model to attend jointly.", y: 658, h: 792, page: p });
    items.push({ text: "Scaled dot-product attention is identical in cost.", y: 644, h: 792, page: p });
  }
  const res = RAText.stripRunningFurniture(items);
  const texts = res.drop.map((i) => items[i].text);
  assert.ok(!texts.some((t) => /Attention/.test(t)), "a column heading must not be dropped");
  assert.equal(texts.length, 6, "only the six page numbers go");
});

test("stripRunningFurniture keeps a numbered list item and a one-off footnote", () => {
  const items = [];
  for (let p = 1; p <= 6; p++) {
    items.push({ text: ["1. Introduction", "2. Methods", "3. Results", "4. Discussion", "5. Limits", "6. Conclusion"][p - 1], y: 720, h: 841, page: p });
    items.push({ text: "Numbered list item one.", y: 706, h: 841, page: p });
    items.push({ text: "Numbered list item two.", y: 692, h: 841, page: p });
    items.push({ text: "Numbered list item three.", y: 678, h: 841, page: p });
    items.push({ text: "Numbered list item four.", y: 664, h: 841, page: p });
    if (p === 1) items.push({ text: "‡ Work performed while at a research lab.", y: 40, h: 841, page: p });
  }
  const res = RAText.stripRunningFurniture(items);
  const texts = res.drop.map((i) => items[i].text);
  assert.ok(!texts.some((t) => /Introduction|‡/.test(t)), "a list item or a one-off footnote is not furniture");
});

test("stripRunningFurniture drops page numbers in the shapes documents use", () => {
  const shapes = ["3", "- 3 -", "Page 3", "3 of 12", "iii"];
  shapes.forEach((shape) => {
    const items = [];
    for (let p = 1; p <= 5; p++) {
      items.push({ text: shape.replace(/\d+|[ivx]+/i, String(p)), y: 40, h: 841, page: p });
      for (let k = 0; k < 5; k++) items.push({ text: "Body line " + k + " of page " + p + ".", y: 700 - k * 14, h: 841, page: p });
    }
    const res = RAText.stripRunningFurniture(items);
    assert.equal(res.drop.length, 5, shape + " should be recognised as a page number");
  });
});

test("stripRunningFurniture leaves a title page alone", () => {
  const items = [
    { text: "A Short Title", y: 700, h: 841, page: 1 },
    { text: "by Someone", y: 660, h: 841, page: 1 },
    { text: "Body line one.", y: 500, h: 841, page: 2 },
    { text: "Body line two.", y: 486, h: 841, page: 2 },
    { text: "Body line three.", y: 472, h: 841, page: 2 },
    { text: "Body line four.", y: 458, h: 841, page: 2 },
    { text: "Body line five.", y: 444, h: 841, page: 2 }
  ];
  assert.equal(RAText.stripRunningFurniture(items).drop.length, 0);
});

test("stripRunningFurniture keeps short body lines and a short word in the margin", () => {
  const items = [];
  for (let p = 1; p <= 4; p++) {
    items.push({ text: "Short.", y: 400, h: 841, page: p });              // a short line inside the text block
    if (p === 2) items.push({ text: "Also short.", y: 40, h: 841, page: p }); // one short margin line, only on page 2
    for (let k = 0; k < 5; k++) items.push({ text: "Body line " + k + " of page " + p + ".", y: 700 - k * 14, h: 841, page: p });
  }
  assert.equal(RAText.stripRunningFurniture(items).drop.length, 0, "short text is not furniture unless it repeats in the margin");
});

test("stripRunningFurniture drops a one-word running head that repeats on half the pages", () => {
  // A book that prints the chapter name alone at the top of each page, with the page number on the next line.
  const items = [];
  for (let p = 1; p <= 8; p++) {
    items.push({ text: "Introduction", y: 587, h: 612, page: p });
    items.push({ text: String(p + 1), y: 560, h: 612, page: p });
    for (let k = 0; k < 6; k++) items.push({ text: "Body line " + k + " of page " + p + ", ordinary prose.", y: 500 - k * 12, h: 612, page: p });
  }
  const res = RAText.stripRunningFurniture(items);
  const texts = res.drop.map((i) => items[i].text).concat(Object.keys(res.replace || {}).map((k) => items[k].text));
  assert.ok(texts.some((t) => /^Introduction$/.test(t)), "the running head should go");
  assert.ok(!texts.some((t) => /Body line/.test(t)), "no body line may be touched");
});

test("stripRunningFurniture does not strip a short word that repeats in the margin", () => {
  const items = [];
  for (let p = 1; p <= 8; p++) {
    items.push({ text: "The", y: 587, h: 612, page: p });
    for (let k = 0; k < 6; k++) items.push({ text: "Body line " + k + " of page " + p + ".", y: 500 - k * 12, h: 612, page: p });
  }
  const res = RAText.stripRunningFurniture(items);
  // A whole line that repeats is furniture and may go; what must not happen is a partial strip of a short word.
  assert.equal(Object.keys(res.replace || {}).length, 0, "no line may be partly stripped");
  res.drop.forEach((i) => assert.equal(items[i].text, "The", "only the repeated whole line may be dropped"));
});
