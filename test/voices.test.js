"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { RATTS } = require("../shared/tts-engine.js");

const v = (name, lang, local) => ({ name, voiceURI: (local ? "local://" : "online://") + name, localService: !!local, lang });

test("English (United States) is the default and only en-US voices are eligible", () => {
  const voices = [v("Amelie", "fr-FR", true), v("Daniel", "en-GB", true), v("Zira", "en-US", true), v("Jenny", "en_US", false)];
  const c = RATTS.chooseVoice(voices, null);
  assert.equal(c.voice.name, "Zira");
  assert.equal(c.localCount, 1);
  assert.equal(c.onlineCount, 1);
});

test("online-only voices are listed but never auto-selected without a saved choice", () => {
  const c = RATTS.chooseVoice([v("Amelie", "fr-FR", true), v("Jenny", "en-US", false)], null);
  assert.equal(c.voice, null);
  assert.equal(c.needsChoice, true);
  assert.equal(c.onlineCount, 1);
  const s = RATTS.chooseVoice([v("Jenny", "en-US", false)], "online://Jenny");
  assert.equal(s.voice.name, "Jenny");
  assert.equal(s.needsChoice, false);
});

test("a local voice is the default over an online one in the same language", () => {
  const c = RATTS.chooseVoice([v("Jenny", "en-US", false), v("Zira", "en-US", true)], null);
  assert.equal(c.voice.name, "Zira");
});

test("never falls back to a voice of another language", () => {
  const c = RATTS.chooseVoice([v("Amelie", "fr-FR", true), v("Hoda", "ar-EG", true), v("Daniel", "en-GB", true)], null);
  assert.equal(c.voice, null);
  assert.equal(c.noLangVoice, true);
});

test("all English regions is an explicit user choice", () => {
  const c = RATTS.chooseVoice([v("Amelie", "fr-FR", true), v("Daniel", "en-GB", true)], null, "en");
  assert.equal(c.voice.name, "Daniel");
});

test("the user's chosen voice is kept, other-language saved voice is ignored", () => {
  const voices = [v("Amelie", "fr-FR", true), v("Zira", "en-US", true), v("Jenny", "en-US", false)];
  assert.equal(RATTS.chooseVoice(voices, "online://Jenny").voice.name, "Jenny");
  assert.equal(RATTS.chooseVoice(voices, "local://Amelie").voice.name, "Zira");
});

test("a chosen online voice that disappears is not silently replaced", () => {
  const c = RATTS.chooseVoice([v("Zira", "en-US", true)], "online://Jenny");
  assert.equal(c.voice, null);
  assert.equal(c.savedMissing, true);
  const back = RATTS.chooseVoice([v("Zira", "en-US", true), v("Jenny", "en-US", false)], "online://Jenny");
  assert.equal(back.voice.name, "Jenny");
  assert.equal(back.savedMissing, false);
});

test("an empty voice list is not treated as a missing chosen voice", () => {
  const c = RATTS.chooseVoice([], "online://Jenny");
  assert.equal(c.savedMissing, false);
  assert.equal(c.noLangVoice, false);
});

test("recommendVoice: Edge uses its local voice, others get the opt-in voice offered, saved choice wins, nothing is auto-selected", () => {
  const pip = { name: "Piper Alba", voiceURI: "piper:alba", localService: true, lang: "en-GB", optIn: true };
  const loc = v("Zira", "en-GB", true);
  const voices = [loc, pip];
  assert.equal(RATTS.recommendVoice(voices, null, "en-GB", false).voice, pip);
  assert.equal(RATTS.recommendVoice(voices, null, "en-GB", true).voice, null);
  assert.equal(RATTS.recommendVoice(voices, "local://Zira", "en-GB", false).voice, null);
  assert.equal(RATTS.recommendVoice(voices, null, "en-US", false).voice, null);
  assert.equal(RATTS.chooseVoice(voices, null, "en-GB").voice, loc);
  assert.equal(RATTS.chooseVoice([pip], null, "en-GB").voice, null);
});

test("recommendVoice: a British English opt-in voice is offered for English (US) with accentMapped, never auto-selected; exact matches are not marked", () => {
  const pip = { name: "Piper Alba", voiceURI: "piper:alba", localService: true, lang: "en-GB", altLangs: ["en-US"], optIn: true };
  const loc = v("Zira", "en-US", true);
  const voices = [loc, pip];
  const r = RATTS.recommendVoice(voices, null, "en-US", false);
  assert.equal(r.voice, pip);
  assert.equal(r.accentMapped, true);
  assert.equal(RATTS.recommendVoice(voices, null, "en-GB", false).accentMapped, false);
  assert.equal(RATTS.recommendVoice(voices, null, "en", false).accentMapped, false);
  assert.equal(RATTS.recommendVoice(voices, null, "en-US", true).voice, null);
  assert.equal(RATTS.recommendVoice(voices, "local://Zira", "en-US", false).voice, null);
  assert.equal(RATTS.recommendVoice(voices, null, "fr-FR", false).voice, null);
  assert.equal(RATTS.voiceMatches(pip, "en-US"), true);
  assert.equal(RATTS.voiceMatches(pip, "en-AU"), false);
  // the online/local voice is still what chooseVoice picks; the opt-in voice is never chosen for the user
  assert.equal(RATTS.chooseVoice(voices, null, "en-US").voice, loc);
  assert.equal(RATTS.chooseVoice([pip], null, "en-US").voice, null);
});

test("US English: LJSpeech is the en-US offer (owner decision Dec 1); Lessac/Ryan stay listed but unrecommended; Alba stays the en-GB offer and the en-US fallback", () => {
  const alba = { name: "Piper Alba", voiceURI: "piper:en_GB-alba-medium", localService: true, lang: "en-GB", altLangs: ["en-US"], optIn: true };
  const lj = { name: "Piper LJSpeech", voiceURI: "piper:en_US-ljspeech-high", localService: true, lang: "en-US", optIn: true };
  const nr = ["Lessac", "Ryan"].map((n) => ({ name: "Piper " + n, voiceURI: "piper:en_US-" + n.toLowerCase() + "-high", localService: true, lang: "en-US", optIn: true, noRecommend: true }));
  const voices = [alba, nr[0], nr[1], lj];
  const r = RATTS.recommendVoice(voices, null, "en-US", false);
  assert.equal(r.voice, lj); // same-region voice wins over the British stand-in
  assert.equal(r.accentMapped, false); // exact US match: no accent label
  assert.equal(RATTS.recommendVoice([alba].concat(nr), null, "en-US", false).voice, alba); // stand-in fallback when no recommendable US voice exists
  assert.equal(RATTS.recommendVoice(voices, null, "en-GB", false).voice, alba);
  assert.equal(RATTS.recommendVoice(nr, null, "en-US", false).voice, null); // Lessac/Ryan alone: never recommended
  nr.concat(lj).forEach((h) => assert.equal(RATTS.voiceMatches(h, "en-US"), true));
  nr.concat(lj).forEach((h) => assert.equal(RATTS.voiceMatches(h, "en-GB"), false));
  assert.equal(RATTS.chooseVoice(voices, "piper:en_US-ryan-high", "en-US").voice.name, "Piper Ryan");
  assert.equal(RATTS.chooseVoice(voices, null, "en-US").voice, null);
});
