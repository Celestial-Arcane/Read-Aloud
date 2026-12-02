const test = require("node:test");
const assert = require("node:assert");
const T = require("../shared/text.js");

const SAMPLES = {
  modern: "The quick brown fox jumps over the lazy dog and the harbour is quiet in the evening.",
  oldNoFn: "Æfter þæm se cyning gefaren wæs, hē æt his burge wunode.",
  oldWithFn: "Hwæt! We Gardena in geardagum, þeodcyninga, þrym gefrunon, hu ða æþelingas ellen fremedon.",
  dialect: "Wot yer on abaht, guv? Oi sed oi would nip dahn t shop an fetch a pint o milk fer me mum.",
  middle: "Whan that Aprille with his shoures soote the droghte of March hath perced to the roote.",
  french: "Le festival du port commence vendredi soir et les musiciens jouent dans la rue.",
  arabic: "مرحبا بكم في مهرجان الميناء مساء الجمعة",
  tiny: "Un ou de en la",
  mixed: "The meeting is at noon. Le festival du port commence vendredi soir et les musiciens jouent dans la rue pour tout le monde. Thanks everyone."
};

test("detectLanguage verdicts are unchanged (the sentence segmenter depends on them)", () => {
  assert.equal(T.detectLanguage(SAMPLES.oldNoFn, 0.5), "fr"); // the known misclassification stays in detectLanguage
  assert.equal(T.detectLanguage(SAMPLES.modern, 0.5), "en");
  assert.equal(T.detectLanguage(SAMPLES.french, 0.5), "fr");
  assert.equal(T.detectLanguage(SAMPLES.arabic, 0.5), "ar");
});

test("confident for clear modern English, French and Arabic", () => {
  assert.deepEqual(T.detectLanguageConfidence(SAMPLES.modern, 0.5), { lang: "en", confident: true });
  assert.deepEqual(T.detectLanguageConfidence(SAMPLES.french, 0.5), { lang: "fr", confident: true });
  assert.deepEqual(T.detectLanguageConfidence(SAMPLES.arabic, 0.5), { lang: "ar", confident: true });
});

test("Old English letters read as French accents are flagged as not confident", () => {
  assert.equal(T.detectLanguageConfidence(SAMPLES.oldNoFn, 0.5).confident, false);
});

test("English with unusual spelling, dialect or Middle English stays English and confident", () => {
  for (const k of ["oldWithFn", "dialect", "middle"]) {
    const d = T.detectLanguageConfidence(SAMPLES[k], 0.5);
    assert.equal(d.lang, "en", k); assert.equal(d.confident, true, k);
  }
});

test("very short text is never confident", () => {
  assert.equal(T.detectLanguageConfidence(SAMPLES.tiny, 0.5).confident, false);
  assert.equal(T.detectLanguageConfidence("", 0.5).confident, false);
});

test("mixed-language text keeps the existing single verdict", () => {
  assert.equal(T.detectLanguageConfidence(SAMPLES.mixed, 0.5).lang, T.detectLanguage(SAMPLES.mixed, 0.5));
});

test("zero evidence is not a confident English verdict", () => {
  const d = T.detectLanguageConfidence("Beowulf Grendel Heorot Hrothgar Wealhtheow Unferth Hygelac", 0.5);
  assert.equal(d.confident, false);
  assert.equal(T.detectLanguageConfidence("qwertyuiop asdfghjkl zxcvbnm", 0.5).confident, false);
});

test("decomposed (NFD) accents give the same verdict as composed (NFC)", () => {
  const nfc = "éèê àâç ùûô îïë œ æ";
  const nfd = nfc.normalize("NFD");
  assert.notEqual(nfc, nfd);
  assert.deepEqual(T.detectLanguageConfidence(nfd, 0.5), T.detectLanguageConfidence(nfc, 0.5));
  const fr = "Le festival du port commence vendredi soir et les musiciens jouent dans la rue pour tout le monde. Nous vous attendons à côté du café.";
  assert.deepEqual(T.detectLanguageConfidence(fr.normalize("NFD"), 0.5), T.detectLanguageConfidence(fr, 0.5));
});
