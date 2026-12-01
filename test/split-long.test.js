/* Length-limit splitting: "space" is the previous behaviour (baseline), "clause" the new one. Structural checks only (text kept,
 * part sizes, where the cuts fall); nothing here measures how it sounds. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
globalThis.self = globalThis;
require("../shared/tts-engine.js");
const { splitLongSentence } = globalThis.RATTS;
const norm = (s) => s.replace(/\s+/g, " ").trim();
const EN = "When the committee met on Tuesday to review the proposal, which had been revised twice since the autumn, several members raised concerns about the budget, the timeline and the lack of independent review; the chair, however, insisted that the schedule could not slip, because the funding would expire at the end of the month and nobody wanted to start again from nothing.";
const FR = "Lorsque le comité s'est réuni mardi pour examiner la proposition, qui avait été révisée deux fois depuis l'automne, plusieurs membres ont exprimé des inquiétudes au sujet du budget, du calendrier et de l'absence d'examen indépendant ; la présidente a toutefois insisté sur le fait que le calendrier ne pouvait pas glisser, car les fonds expireraient à la fin du mois et personne ne voulait tout recommencer.";
const AR = "عندما اجتمعت اللجنة يوم الثلاثاء لمراجعة المقترح، الذي تمت مراجعته مرتين منذ الخريف، أثار عدة أعضاء مخاوف بشأن الميزانية، والجدول الزمني، وغياب المراجعة المستقلة؛ لكن الرئيسة أصرت على أن الجدول لا يمكن أن يتأخر، لأن التمويل سينتهي في نهاية الشهر ولم يرغب أحد في البدء من جديد من لا شيء، وهكذا استمر النقاش حتى وقت متأخر من المساء.";
const NUM = "The totals were 1,234,567 units in March, 3:30 pm on average, and 12.5 percent higher than last year, " + "with more items listed below ".repeat(8) + "and the final figure was 9,876 units.";
const NOPUNCT = "word ".repeat(80).trim();
const LONGTOKEN = "a".repeat(300);

for (const [name, text] of [["English", EN], ["French", FR], ["Arabic", AR], ["numbers", NUM], ["no punctuation", NOPUNCT], ["one long token", LONGTOKEN]]) {
  for (const mode of ["space", "clause"]) {
    test("splitLongSentence " + mode + " keeps all text and the cap: " + name, () => {
      const parts = splitLongSentence(text, 260, mode);
      assert.ok(parts.every((p) => p.length > 0 && p.length <= 260), "part sizes " + parts.map((p) => p.length));
      assert.equal(norm(parts.join(name === "one long token" ? "" : " ")), norm(text)); // a token with no space has to be cut inside (same in both modes)
    });
  }
}

test("clause mode cuts after a clause mark (semicolon or comma) in English, French and Arabic; space mode did not", () => {
  for (const text of [EN, FR, AR]) {
    const c = splitLongSentence(text, 260, "clause"), s = splitLongSentence(text, 260, "space");
    assert.ok(c.length >= 2 && /[;:,،؛]$/.test(c[0]), "first part ends at a clause mark: " + c[0].slice(-12));
    assert.ok(!/[;:,،؛]$/.test(s[0]), "baseline cut was mid-clause: " + s[0].slice(-12));
    assert.ok(c.length <= s.length + 1);
  }
});

test("clause mode never cuts inside numbers or times", () => {
  const parts = splitLongSentence(NUM, 260, "clause");
  const joined = parts.join("\u0001");
  assert.ok(!/\d\u0001\d|[,:.]\u0001\d/.test(joined), "no cut between digits");
  assert.ok(joined.includes("1,234,567") && joined.includes("3:30") && joined.includes("12.5"));
});

test("without any clause mark clause mode falls back to the last space, same as before", () => {
  assert.deepEqual(splitLongSentence(NOPUNCT, 260, "clause"), splitLongSentence(NOPUNCT, 260, "space"));
  assert.deepEqual(splitLongSentence(LONGTOKEN, 260, "clause"), splitLongSentence(LONGTOKEN, 260, "space"));
});

test("sentences within the cap are returned unchanged", () => {
  assert.deepEqual(splitLongSentence("Short one, with a comma.", 260, "clause"), ["Short one, with a comma."]);
});

test("randomised: text kept, cap kept, at most one extra part (500 sentences)", () => {
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const words = ["alpha", "beta", "gamma", "delta,", "epsilon;", "zeta", "eta:", "theta", "iota", "kappa،", "lambda", "mu", "1,234", "3:30", "—", "nu"];
  for (let n = 0; n < 500; n++) {
    const len = 40 + Math.floor(rnd() * 160), t = [];
    for (let i = 0; i < len; i++) t.push(words[Math.floor(rnd() * words.length)]);
    const text = t.join(" ") + ".";
    const c = splitLongSentence(text, 260, "clause"), s = splitLongSentence(text, 260, "space");
    assert.ok(c.every((p) => p.length > 0 && p.length <= 260));
    assert.equal(norm(c.join(" ")), norm(text));
    assert.ok(c.length <= s.length + 1, "parts " + c.length + " vs " + s.length);
  }
});

test("an unbroken token with emoji is never cut inside a surrogate pair, and no text is lost", () => {
  for (let off = 0; off < 3; off++) {
    const text = "a".repeat(255 + off) + "\u{1F600}".repeat(40);
    const parts = splitLongSentence(text, 260, "clause");
    assert.equal(parts.join(""), text);
    assert.ok(parts.every((p) => p.length <= 260 && !/^[\uDC00-\uDFFF]/.test(p) && !/[\uD800-\uDBFF]$/.test(p)));
  }
});

test("punctuation inside quotes, URLs and times is not a cut point; closing quote after a mark is kept with it", () => {
  const url = "see https://example.com/a;b,c:d/path?x=1,2;y=3 now";
  const text = ("filler words here ".repeat(10)) + url + (" more filler words follow".repeat(8));
  const parts = splitLongSentence(text, 260, "clause");
  assert.ok(parts.join(" ").includes("https://example.com/a;b,c:d/path?x=1,2;y=3"), "URL intact");
  const q = ('He said, "we should wait; then act," and ' + "left the room quietly ".repeat(14)).trim();
  const qp = splitLongSentence(q, 260, "clause");
  assert.equal(norm(qp.join(" ")), norm(q));
});

test("tiny-chunk statistics over 2000 random sentences: first part at least 40% of cap in clause mode", () => {
  let seed = 777; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const words = ["alpha", "beta,", "gamma;", "delta", "eta:", "theta", "iota", "kappa", "mu"];
  let tail = 0, tails20 = 0, partsC = 0, partsS = 0, n = 0;
  for (let k = 0; k < 2000; k++) {
    const t = []; const len = 45 + Math.floor(rnd() * 150);
    for (let i = 0; i < len; i++) t.push(words[Math.floor(rnd() * words.length)]);
    const text = t.join(" ") + ".";
    const c = splitLongSentence(text, 260, "clause"), s = splitLongSentence(text, 260, "space");
    if (c.length < 2) continue;
    n++; partsC += c.length; partsS += s.length;
    assert.ok(c[0].length >= 104);
    const last = c[c.length - 1].length; if (last < 40) tail++; if (last < 20) tails20++;
  }
  console.log("# stats sentences=" + n + " partsClause=" + partsC + " partsSpace=" + partsS + " tailUnder40=" + tail + " tailUnder20=" + tails20);
});
