/*
 * ReadAloud reader page: loads a PDF (via bundled pdf.js), an HTML file or a .txt file,
 * splits it into sentences, renders them as clickable spans and reads them
 * aloud with the shared TTS engine. Module script so it can import pdf.js.
 */
import * as pdfjsLib from "../vendor/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "../vendor/pdfjs/pdf.worker.min.mjs";

const RAText = window.RAText;
const RAStore = window.RAStore;
const engine = window.RATTS.createEngine({ rate: 1, pitch: 1 });

const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const controls = document.getElementById("controls");
const textView = document.getElementById("text-view");
const progressEl = document.getElementById("progress");
const rateInput = document.getElementById("rate");
const pitchInput = document.getElementById("pitch");
const voiceSelect = document.getElementById("voice");
/* Custom accessible voice listbox with inline per-voice download (his spec: arrow in front of each
   undownloaded Piper voice, circular progress while downloading, gone at 100%). The native select
   stays as the state store and fallback; this only enhances it. */
const voiceDropdown = VoiceDropdown.attach(voiceSelect, {
  /* The reader's options carry numeric indexes into speechSynthesis.getVoices(), not voiceURIs. */
  piperIdOfOption: function (o) {
    const i = parseInt(o.value, 10);
    const list = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    const v = list[i];
    return v && typeof v.voiceURI === "string" && v.voiceURI.indexOf("piper:") === 0 ? v.voiceURI.slice(6) : null;
  },
  onStateChange: function () { updateVoiceNotice(voiceChoice()); }
});

let sentences = [];
let sentenceEls = [];
/* Roving tabindex over the sentence spans. With every span at tabindex 0 a 400-sentence document was 400
   Tab stops before the player controls, so a keyboard user could not reach anything past the text. Exactly one
   span carries tabindex 0 - the one focus is on, or the first - and the rest carry -1, which keeps them
   reachable with the arrow keys and out of the Tab sequence. Nothing else changes tab order. */
let rovingIndex = 0;
/* Set when the user moves focus inside the text with the arrow keys: the focus ring then stays where
   they put it, and the audio stops pulling it along until the next play, pause or stop. */
let focusPinned = false;
function setRoving(i, focus) {
  if (!sentenceEls.length) { rovingIndex = 0; return; }
  const n = Math.max(0, Math.min(sentenceEls.length - 1, i));
  sentenceEls.forEach((el, j) => { if (el) el.tabIndex = j === n ? 0 : -1; });
  rovingIndex = n;
  if (focus && sentenceEls[n]) sentenceEls[n].focus();
}
function syncRoving() { if (sentenceEls.length) setRoving(Math.min(rovingIndex, sentenceEls.length - 1), false); }
let lastSpeechError = null;
let lastSpeechMessage = null; // the cause the failing path itself reported (Piper carries one)
let savedVoiceURI = null;
let autoVoiceURI = null; // default Piper pick (model already downloaded): used for this view only, never saved
let voiceTouched = false; // the user changed the voice by hand in this view
let userChoseLang = false; // set when the user picks a language; detection never overrides it
let voiceLang = "en-US"; // chosen by the user in the Language control; English by default; not stored
let connNote = ""; // connection message shown in the voice notice
let blockedNotice = false;
let currentFileKey = null;
let lastPosSave = 0;

const voiceNotice = document.getElementById("voice-notice");

function voiceChoice() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  return window.RATTS.chooseVoice(voices, savedVoiceURI || autoVoiceURI, voiceLang);
}

// Online voices are listed automatically with local ones. The browser or OS
// decides which voices are online; spoken text for an online voice is sent
// to that provider, so the notice says so whenever one is selected.
function updateVoiceNotice(choice) {
  const lines = [];
  if (choice.savedMissing) {
    lines.push("Your selected voice is not in the list right now (an online voice is unavailable while the connection is down). " +
      "Reading is paused. It will come back when the voice list refreshes, or choose another voice.");
  } else if (choice.needsChoice) {
    lines.push("Only online voices are available for this language. Choose a voice from the list to start reading; spoken text for an online voice is sent to your browser's or system's voice provider.");
  } else if (choice.noLangVoice) {
    const names = langName(voiceLang);
    const have = [...new Set((window.speechSynthesis ? window.speechSynthesis.getVoices() : []).map((v) => v.lang))].sort().join(", ");
    lines.push(`No voice for ${names} is available in this browser or system, so playback is paused and no other voice is substituted. ` +
      (have ? `Voice languages installed: ${have}. ` : "") + "Add a voice for this language in your system speech settings, or choose another language.");
  } else if (choice.voice && choice.voice.localService === false) {
    lines.push("This is an online voice: spoken text is sent to your browser's or system's voice provider.");
  }
  if (langNote) lines.push(langNote);
  if (connNote) lines.push(connNote);
  voiceNotice.hidden = !lines.length;
  voiceNotice.textContent = lines.join(" ");
}

// Gate every playback entry point: no eligible voice means explain, never
// speak with a voice of another language or a voice the user did not choose.
function playbackAllowed() {
  const c = voiceChoice();
  if (c.savedMissing || c.noLangVoice || c.needsChoice) {
    updateVoiceNotice(c);
    blockedNotice = true;
    progressEl.textContent = c.savedMissing
      ? "The selected voice is unavailable, so playback is paused. Choose another voice or wait for the list to refresh."
      : c.needsChoice
        ? "Choose a voice from the list to start reading."
        : "No voice for this language is available, so playback is paused.";
    return false;
  }
  return true;
}

function scheduleSaveSettings() {
  RAStore.saveSettings({
    rate: parseFloat(rateInput.value),
    pitch: parseFloat(pitchInput.value),
    voiceURI: savedVoiceURI
  });
}

function scheduleSavePosition(index) {
  if (!currentFileKey) return;
  const now = Date.now();
  if (now - lastPosSave < 1500) return;
  lastPosSave = now;
  RAStore.savePosition(currentFileKey, index);
}

/* ---------- PDF and TXT extraction ---------- */

// Local OCR for scanned pages. Everything is loaded from packaged files
// (worker, WASM core, language data); no image or text leaves the device.
let ocrWorker = null;
let ocrGen = 0;
function endLater(w) {
  setTimeout(() => { try { Promise.resolve(w.terminate()).catch(() => {}); } catch (e) { /* already gone */ } }, 250);
}
async function getOcrWorker() {
  if (ocrWorker) return ocrWorker;
  const gen = ocrGen;
  const base = new URL("../vendor/tesseract/", location.href).href;
  const created = await Tesseract.createWorker("eng+ara+fra", 1, {
    workerPath: base + "worker.min.js",
    corePath: base,
    langPath: base + "lang",
    workerBlobURL: false,
    cacheMethod: "none",
    gzip: true
  });
  // Cancelled or replaced while the engine was starting: do not keep it.
  if (gen !== ocrGen) { endLater(created); throw new Error("cancelled"); }
  ocrWorker = created;
  return ocrWorker;
}
async function stopOcr() {
  const w = ocrWorker;
  ocrWorker = null;
  ocrGen++;
  // Terminate shortly after, not in the same instant: ending the engine within
  // its first milliseconds of a recognition leaves an internal step failing
  // on a missing worker (an unhandled rejection in Firefox). The interface
  // does not wait for the teardown, so Cancel stays immediate.
  if (w) endLater(w);
}

async function pageToCanvas(page) {
  // Pixel floor for compact-packaged scans: their page boxes can be a few
  // hundred points wide, where a fixed 2x render leaves too few pixels for
  // reliable recognition. Normal pages (>=500 pt at 1x) keep the 2x render.
  const at1 = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.max(2, 1000 / at1.width) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  return canvas;
}


// Scan layout helpers (local, pixel-only). A page whose ink has an empty
// vertical gutter all the way down is OCR'd one column at a time so lines of
// neighbouring columns are not read across. Anything ambiguous (a heading
// spanning the columns, noisy gutter) falls back to whole-page recognition.
function findColumnRanges(canvas) {
  const scale = Math.min(1, 700 / canvas.width);
  const w = Math.max(1, Math.round(canvas.width * scale)), h = Math.max(1, Math.round(canvas.height * scale));
  const small = document.createElement("canvas");
  small.width = w; small.height = h;
  const g = small.getContext("2d", { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const col = new Array(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (px[i + 3] > 0 && (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) < 140) col[x]++;
  }
  small.width = small.height = 0;
  const noise = Math.max(0, Math.floor(h * 0.002));
  let first = col.findIndex((c) => c > noise), last = -1;
  for (let x = w - 1; x >= 0; x--) if (col[x] > noise) { last = x; break; }
  if (first < 0 || last - first < w * 0.3) return null;
  const minGap = Math.max(6, Math.round(w * 0.04)), minSide = Math.round((last - first) * 0.15);
  const cuts = [];
  let x = first;
  while (x <= last) {
    if (col[x] > noise) { x++; continue; }
    let e = x; while (e <= last && col[e] <= noise) e++;
    if (e - x >= minGap && x - first >= minSide && last - e >= minSide) cuts.push([x, e]);
    x = e;
  }
  if (!cuts.length || cuts.length > 3) return null;
  const ranges = []; let from = first;
  for (const [a, b] of cuts) { ranges.push([from, a]); from = b; }
  ranges.push([from, last + 1]);
  return ranges.map(([a, b]) => [Math.max(0, Math.floor(a / scale) - 12), Math.min(canvas.width, Math.ceil(b / scale) + 12)]);
}
function cropColumn(canvas, x0, x1) {
  const pad = 30;
  const c = document.createElement("canvas");
  c.width = x1 - x0 + pad * 2; c.height = canvas.height;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(canvas, x0, 0, x1 - x0, canvas.height, pad, 0, x1 - x0, canvas.height);
  return c;
}
function rotatedCopy(canvas, deg) {
  const c = document.createElement("canvas");
  const swap = deg === 90 || deg === 270;
  c.width = swap ? canvas.height : canvas.width; c.height = swap ? canvas.width : canvas.height;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(deg * Math.PI / 180);
  g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}
function wordLikeShare(text) {
  const compact = (text || "").replace(/[\s\u200e\u200f]/g, "");
  if (!compact.length) return 1;
  const words = (text.match(/[A-Za-z\u00C0-\u024F]{3,}|[\u0600-\u06FF]{3,}/g) || []).join("");
  return words.length / compact.length;
}
// Tesseract sometimes drops a whole line of an Arabic scan without any sign
// (seen with the packaged data at some page scales). When the first pass reads
// as mostly Arabic, read the page once more from a black-and-white copy with
// Arabic listed first, and keep that result only if it holds at least as much
// Arabic. Latin pages never take this path, so their results are unchanged.
function arabicLetters(t) { return (String(t).match(/[\u0600-\u06FF]/g) || []).length; }
function binarizedCopy(src) {
  const c = document.createElement("canvas");
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext("2d");
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data, hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0; d[i] = g; hist[g]++; }
  const total = c.width * c.height;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sb = 0, wb = 0, best = -1, th = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = total - wb; if (!wf) break;
    sb += i * hist[i];
    const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) * (mb - mf);
    if (v > best) { best = v; th = i; }
  }
  for (let i = 0; i < d.length; i += 4) { const v = d[i] > th ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  return c;
}
async function arabicSecondPass(worker, canvas, text, rec) {
  const ar = arabicLetters(text), la = (String(text).match(/[A-Za-z]/g) || []).length;
  if (ar < 10 || ar < la * 0.5) return text;
  const bin = binarizedCopy(canvas);
  try {
    await worker.reinitialize("ara+eng+fra");
    const r = await rec(bin);
    const t2 = r.data.text || "";
    return arabicLetters(t2) >= ar ? t2 : text;
  } finally {
    bin.width = bin.height = 0;
    try { await worker.reinitialize("eng+ara+fra"); } catch (e) { /* worker ended */ }
  }
}

async function recognizePage(worker, canvas, alive) {
  const rec = async (c) => { if (!alive()) throw new Error("cancelled"); return worker.recognize(c); };
  const ranges = findColumnRanges(canvas);
  if (ranges) {
    const parts = [];
    for (const [a, b] of ranges) {
      const c = cropColumn(canvas, a, b);
      const r = await rec(c);
      const colText = await arabicSecondPass(worker, c, r.data.text || "", rec);
      c.width = c.height = 0;
      parts.push(colText.trim());
    }
    const all = parts.join(" ");
    const ar = (all.match(/[\u0600-\u06FF]/g) || []).length, la = (all.match(/[A-Za-z]/g) || []).length;
    // A sideways scan shows its text lines as vertical stripes that look like columns. Their text is not
    // word-like, so fall through to the whole-page read, which also tries the other orientations.
    if (wordLikeShare(all) >= 0.45) {
      if (ar > la) parts.reverse(); // right-to-left page: first column is on the right
      return RAText.splitOnScriptSwitch(parts.filter(Boolean).join("\n\n"));
    }
  }
  const res = await rec(canvas);
  let best = res.data, bestText = best.text || "";
  const firstPass = best;
  // Wrong orientation (a sideways or upside-down scan) produces scattered
  // one- and two-character fragments, even when the engine reports a middling
  // confidence. When the text does not look like words, try the other
  // orientations and keep one only if it is clearly more word-like.
  if (wordLikeShare(bestText) < 0.45) {
    let bestShare = wordLikeShare(bestText);
    for (const deg of [90, 270, 180]) {
      const rc = rotatedCopy(canvas, deg);
      const r = await rec(rc);
      rc.width = rc.height = 0;
      const share = wordLikeShare(r.data.text || "");
      if (share >= bestShare + 0.25 && (r.data.confidence || 0) >= 60) { best = r.data; bestText = r.data.text || ""; bestShare = share; }
    }
  }
  if (best === firstPass) bestText = await arabicSecondPass(worker, canvas, bestText, rec);
  return RAText.splitOnScriptSwitch(bestText.trim());
}

/* A few Arabic code points carry a whole phrase in one character: U+FDF2 is the Allah ligature, U+FDFD the
   basmala. A reader should say the words, not the glyph, and PDF text layers do carry the code point. Only code
   points verified against a real file are mapped; the rest of U+FDF0-U+FDFF and every presentation form in
   U+FE70-U+FEFF is left exactly as the PDF wrote it, because those render correctly today and rewriting them
   would change text nobody asked to change. U+FDFA and U+FDFB are deliberately absent: PDF producers decompose
   them into reversed letter runs before they reach us, so there is nothing faithful to map. */
const ARABIC_LIGATURE_TEXT = {
  "\uFDF2": "\u0627\u0644\u0644\u0647",                                                       // ALLAH -> الله
  "\uFDFD": "\u0628\u0633\u0645 \u0627\u0644\u0644\u0647 \u0627\u0644\u0631\u062d\u0645\u0646 \u0627\u0644\u0631\u062d\u064a\u0645" // BISMILLAH -> بسم الله الرحمن الرحيم
};
function expandArabicLigatures(text) {
  if (!/[\uFDF0-\uFDFF]/.test(text)) return text;
  return text.replace(/[\uFDF0-\uFDFF]/g, (c) => ARABIC_LIGATURE_TEXT[c] || c);
}

async function extractPdfText(file, token, onPartial) {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;
  try {
  // segments: text-layer pages keep the existing visual-order RTL repair as
  // one run; OCR output is already in logical order and is never repaired.
  const segments = [];
  let out = [];
  let ocrPages = 0;
  /* Running headers, footers and page numbers are furniture, and read aloud they turn every page into the
     document's title. Each text line keeps the page it came from and its baseline, so the strip can tell a
     line that comes back on every page from a line of the document itself. OCR pages carry no marks:
     recognised text is already the visible content, and the strip only ever sees text-layer lines. */
  let runMeta = [];
  const flushTextRun = () => {
    if (!out.length) return;
    const marks = [];
    for (let i = 0; i < out.length; i++) if (runMeta[i]) marks.push({ text: out[i], y: runMeta[i].y, h: runMeta[i].h, page: runMeta[i].page, i: i });
    let keep = out;
    if (marks.length && RAText.stripRunningFurniture) {
      const res = RAText.stripRunningFurniture(marks);
      const stripIdx = {};
      Object.keys(res.replace || {}).forEach((k) => { stripIdx[marks[Number(k)].i] = res.replace[k]; });
      if (res.drop.length || Object.keys(stripIdx).length) {
        const drop = new Set(res.drop.map((k) => marks[k].i));
        keep = out.map((t, i) => (stripIdx[i] !== undefined ? stripIdx[i] : t)).filter((t, i) => !drop.has(i));
      }
    }
    segments.push({ ocr: false, text: keep.join("\n") });
    out = []; runMeta = [];
  };
  /* Hand the text recognised so far to the caller after every page, so a long scan can be read while
     the rest of it is still being recognised. */
  const soFar = () => {
    if (!onPartial) return;
    let t = segments.map((sg) => sg.text).join("\n");
    if (out.length) t += (t ? "\n" : "") + out.join("\n");
    onPartial(t);
  };
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    if (token !== loadToken) throw new Error("cancelled");
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const hasText = content.items.some((it) => it.str && it.str.trim());
    if (!hasText) {
      // No text layer: recognise the page image locally.
      if (typeof Tesseract === "undefined") { out.push(""); continue; }
      if (out.length) flushTextRun();
      /* The text before a scanned page is complete at this point: hand it over before recognition starts,
         so a mixed document shows its first pages at once instead of waiting for the scan behind them. */
      soFar();
      ocrPages++;
      setStatusText("Recognising text on page " + pageNum + " of " + pdf.numPages + " (scanned page, done on this device)…");
      if (token === loadToken) cancelOcrBtn.hidden = false; // a superseded load must not re-show it
      const worker = await getOcrWorker();
      if (token !== loadToken) throw new Error("cancelled");
      const canvas = await pageToCanvas(page);
      const pageText = await recognizePage(worker, canvas, () => token === loadToken);
      canvas.width = canvas.height = 0;
      if (token !== loadToken) throw new Error("cancelled");
      segments.push({ ocr: true, text: pageText + "\n" });
      soFar();
      continue;
    }
    // Rebuild lines from positioned items, then paragraphs between pages.
    // Multi-column pages: rebuild each column independently so columns do
    // not interleave line by line (RAText.splitColumns returns one column
    // for ordinary single-column pages, leaving behavior unchanged).
    const pageStart = out.length;
    const vp = page.view || null;
    const pageBase = vp ? vp[1] : 0;
    const pageH = vp ? (vp[3] - vp[1]) : 0;
    /* Pushes a text line and its position: y is the baseline of the line's first item, in page points. */
    const pushTextLine = (t, items2) => {
      out.push(t);
      const first = items2 && items2.length ? items2[0] : null;
      runMeta.push({ y: first && first.transform ? first.transform[5] - pageBase : null, h: pageH, page: pageNum });
    };
    for (const columnItems of RAText.splitColumns(RAText.foldMarks(content.items))) {
      let lastY = null;
      let lineItems = [];
      for (const item of columnItems) {
        const y = item.transform ? item.transform[5] : null;
        // A zero-width mark (shadda, kasra, damma) sits above or below the baseline: it never starts a new line.
        const riding = item.width === 0 && item.str && /^[\s\u0000\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\uFC5E-\uFC63\uFE70-\uFE7F]*$/.test(item.str);
        if (lastY !== null && y !== null && !riding && Math.abs(y - lastY) > 2) {
          pushTextLine(RAText.lineFromItems(lineItems), lineItems);
          lineItems = [];
        }
        lineItems.push(item);
        if (!riding) lastY = y;
        // Empty hasEOL items are line-break markers: flush the pending line
        // once, never as a blank line (a blank line here would break
        // de-hyphenation of words split across lines).
        if (item.hasEOL) { const l = RAText.lineFromItems(lineItems); if (l) pushTextLine(l, lineItems); lineItems = []; lastY = null; }
      }
      const rest = RAText.lineFromItems(lineItems);
      if (rest) pushTextLine(rest, lineItems);
    }
    // A sentence cut by the page break stays one sentence: drop the blank line left by the previous page.
    if (pageStart > 1 && out[pageStart - 1] === "" && out.length > pageStart && out[pageStart - 2] &&
        RAText.continuesAcrossPages(out[pageStart - 2], out[pageStart])) { out.splice(pageStart - 1, 1); runMeta.splice(pageStart - 1, 1); }
    out.push(""); runMeta.push(null); // paragraph break between pages
    /* The text of a text-layer page is not handed over after every page. Each hand-over re-splits the whole
       document so far and rebuilds the page, so a 194-page file was split 194 times over a growing document:
       that was the 65 seconds it took to open, not the extraction. The run is handed over once, when it ends
       or when a scanned page interrupts it, and the text is exactly what it always was. */

  }
  flushTextRun();
  /* A document that had a scanned page has already been showing text while it was being read. Hand the
     text run that follows the last scanned page over the same way, or those sentences only appear when
     the player reaches the end of the queue and stops. An all-text document keeps its single hand-over,
     which is where the speed comes from. */
  if (ocrPages) soFar();
  cancelOcrBtn.hidden = true;
  await stopOcr();
  /* A recognised page carries no line positions, so the strip that removes running heads and page numbers from
     a text-layer page cannot see them. The same furniture is still identifiable on a scan by where it sits and
     by coming back page after page with only the digits changing, so the recognised pages go through their own
     pass here, before the pages are joined. It never runs on fewer than three pages. */
  let furniture = [];
  const fusedCuts = [];
  if (ocrPages) {
    const ocrSegs = segments.filter((sg) => sg.ocr);
    const pageTexts = ocrSegs.map((sg) => sg.text);
    furniture = RAText.stripOcrFurniture ? RAText.stripOcrFurniture(pageTexts, fusedCuts) : [];
    if (furniture.length || fusedCuts.length) ocrSegs.forEach((sg, i) => { sg.text = pageTexts[i]; });
    if (furniture.length && typeof console !== "undefined" && console.debug) {
      console.debug("ReadAloud: " + furniture.length + " running-head/footer line(s) removed from " + ocrPages + " recognised page(s): " + furniture.join(" | "));
    }
    /* A head fused to the page's first sentence is cut off the front of that line, never dropped, so the line
       itself stays. The log names what was cut and what was kept, one entry per page. */
    if (fusedCuts.length && typeof console !== "undefined" && console.debug) {
      console.debug("ReadAloud: " + fusedCuts.length + " running head(s) cut from a fused opening line, sentence kept: " + fusedCuts.join(" | "));
    }
  }
  const joined = segments.map((sg) => sg.ocr ? sg.text : RAText.fixVisualOrderRtl(sg.text)).join("\n");
  lastOcrPages = ocrPages;
  // One debug line per file when the repair fired: the count only, never the individual substitutions.
  let lamAlefFixes = 0;
  const lamAlefText = RAText.fixLamAlefOrder(RAText.normalizeExtractedText(joined), () => { lamAlefFixes++; });
  if (lamAlefFixes && typeof console !== "undefined" && console.debug) {
    console.debug("ReadAloud: lam-alef repair " + lamAlefFixes + " substitution" + (lamAlefFixes === 1 ? "" : "s") +
      " in " + lamAlefText.length + " characters");
  }
  return expandArabicLigatures(lamAlefText);
  } finally {
    // Release the parsed document and its worker-side page data.
    try { await loadingTask.destroy(); } catch (e) { /* already released */ }
  }
}

/* Text and HTML are decoded from bytes: UTF-8 when valid, otherwise Windows-1256 or Windows-1252 when the bytes look like it, and a warning (fileNote) whenever the encoding is a guess or the text was repaired. */
async function decodeTextFile(file) {
  const d = RAText.decodeBytes(new Uint8Array(await file.arrayBuffer()));
  fileNote = d.warning || "";
  return d.text;
}

async function extractHtmlText(file) {
  return RAText.normalizeExtractedText(RAHtml.htmlToText(await decodeTextFile(file)));
}

async function extractTxtText(file) {
  return RAText.normalizeExtractedText(await decodeTextFile(file));
}

/* ---------- File checks that run before anything is reset ---------- */

const MAX_TEXT_BYTES = 10 * 1024 * 1024; // 10 MiB for text and HTML files
const MAX_PDF_BYTES = 100 * 1024 * 1024; // 100 MiB for PDFs (value is a proposal, not yet measured)
const fileMsg = document.getElementById("file-msg");
let fileNote = "";
function showFileMsg(text, kind) {
  if (!fileMsg) return;
  fileMsg.textContent = text || "";
  fileMsg.dataset.kind = kind || "";
  fileMsg.setAttribute("role", kind === "error" ? "alert" : "status");
  fileMsg.hidden = !text;
}
const BINARY_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|heic|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|gz|tgz|tar|epub|mobi|exe|dll|bin|iso|dmg|mp3|wav|ogg|flac|m4a|mp4|mov|avi|mkv|webm)$/i;
const SUPPORTED_NOTE = "ReadAloud reads PDF (.pdf), plain text (.txt) and HTML (.html, .htm) files.";
/* Returns an error text, or "" when the file may be opened. Reads only the first 8 KB. */
async function checkFile(file) {
  const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
  const name = shortName(file.name, 40);
  if (isPdf) {
    return file.size > MAX_PDF_BYTES
      ? "\"" + name + "\" is " + (file.size / 1048576).toFixed(1) + " MiB, which is over the 100 MiB limit for PDF files. Choose a smaller file."
      : "";
  }
  if (BINARY_EXT.test(file.name) || /^(image|audio|video)\//.test(file.type)) {
    return "\"" + name + "\" cannot be read: this file type is not supported. " + SUPPORTED_NOTE;
  }
  if (file.size > MAX_TEXT_BYTES) {
    return "\"" + name + "\" is " + (file.size / 1048576).toFixed(1) + " MiB, which is over the 10 MiB limit for text and HTML files. Choose a smaller file.";
  }
  let kind = null;
  try { kind = RAText.sniffUnsupported(new Uint8Array(await file.slice(0, 8192).arrayBuffer())); } catch (e) { /* unreadable: the load below reports it */ }
  if (kind) return "\"" + name + "\" cannot be read: it looks like " + kind + ". " + SUPPORTED_NOTE;
  return "";
}

/* ---------- Rendering and playback ---------- */

/* Direction of the whole document from its first strong character (Hebrew, Arabic, Syriac, Thaana, NKo and Arabic presentation forms = rtl; any other letter = ltr). Set explicitly because every sentence carries its own dir="auto": an auto article would see no text of its own and fall back to ltr. */
function documentDirection(list) {
  const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/, LTR = /\p{L}/u;
  for (const s of list) {
    for (const ch of s) { if (RTL.test(ch)) return "rtl"; if (LTR.test(ch)) return "ltr"; }
  }
  return "ltr";
}

function makeSentenceSpan(s, i) {
  const span = document.createElement("span");
  // A sentence of several thousand characters (a file with no punctuation) is laid out as its own block: as one inline box over
  // thousands of lines the browser lays it out in quadratic time and Play takes seconds to start.
  span.className = s.length > 8000 ? "sentence long" : "sentence";
  span.setAttribute("dir", "auto"); // each sentence picks its own direction from its first strong character, so the speaking bar (:dir() in reader.css) sits on the side the sentence starts, even in mixed-script documents
  span.textContent = s; // the gap between sentences is a text node between the spans (below), so it sits on the article side, not inside an isolated span
  span.tabIndex = -1; // set to 0 for the one roving stop by syncRoving()
  span.setAttribute("role", "button");
  span.setAttribute("aria-label", "Read from sentence " + (i + 1));
  span.addEventListener("click", () => {
    if (playbackAllowed()) playFullFrom(i); // click any sentence to start reading from it
  });
  span.addEventListener("contextmenu", (ev) => {
    const off = caretOffsetInSpan(span, ev.clientX, ev.clientY);
    if (off < 0) return; // no caret position available: leave the normal menu alone
    ev.preventDefault();
    readFromWord(i, off);
  });
  span.addEventListener("focus", () => { if (rovingIndex !== i) setRoving(i, false); });
  span.addEventListener("keydown", (ev) => {
    /* Enter plays from this sentence; Space toggles pause and resume like it does everywhere else in the reader.
       Space used to play from the sentence here, which was harmless while reaching a sentence took hundreds of
       Tab presses and is not harmless now that one Tab lands in the text: the first Space after tabbing in
       restarted the sentence instead of pausing. preventDefault also stops the document handler from toggling a
       second time, because it returns early on a handled event. */
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (playbackAllowed()) playFullFrom(i);
      return;
    }
    if (ev.key === " " || ev.key === "Spacebar") {
      ev.preventDefault();
      togglePlayback();
      return;
    }
    /* Arrow keys inside the text move between sentences. Up and Down are used rather than Left and Right because
       Left and Right already skip a sentence during playback, and that shortcut stays where it was. */
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp" || ev.key === "Home" || ev.key === "End") {
      ev.preventDefault();
      ev.stopPropagation();
      const last = sentenceEls.length - 1;
      const to = ev.key === "Home" ? 0 : ev.key === "End" ? last : ev.key === "ArrowDown" ? i + 1 : i - 1;
      focusPinned = true;
      setRoving(to, true);
    }
  });
  return span;
}
function renderSentences() {
  textView.innerHTML = "";
  textView.setAttribute("dir", documentDirection(sentences));
  sentenceEls = sentences.map((s, i) => makeSentenceSpan(s, i));
  sentenceEls.forEach((el, i) => { if (i > 0) textView.appendChild(document.createTextNode(" ")); textView.appendChild(el); });
  syncRoving();
}
/* Add the sentences recognised since the last render to the end of the page, without rebuilding what is
   already there: the text grows under the reader instead of jumping back to the top. */
function appendSentences(from) {
  for (let i = from; i < sentences.length; i++) {
    if (i > 0) textView.appendChild(document.createTextNode(" "));
    const span = makeSentenceSpan(sentences[i], i);
    textView.appendChild(span);
    sentenceEls.push(span);
  }
  textView.setAttribute("dir", documentDirection(sentences));
  syncRoving();
}

/* ---------- Read from the right-clicked word ---------- */

// The queue normally holds every sentence whole. A right-click replaces one
// entry with the text from the clicked word onward; any other start restores it.
let truncatedAt = -1;
let markedEl = null, markedText = "";

// Dim the part of the clicked sentence that is skipped, so the highlight starts at the clicked word.
function markFrom(i, start) {
  clearMark();
  const el = sentenceEls[i];
  if (!el) return;
  markedEl = el; markedText = el.textContent;
  el.textContent = "";
  const skipped = document.createElement("span");
  skipped.className = "skipped"; skipped.textContent = markedText.slice(0, start);
  el.appendChild(skipped);
  const rest = document.createElement("span");
  rest.className = "rest"; rest.textContent = markedText.slice(start);
  el.appendChild(rest);
  el.classList.add("partial");
}
function clearMark() {
  if (markedEl) { markedEl.textContent = markedText; markedEl.classList.remove("partial"); }
  markedEl = null; markedText = "";
}

function playFullFrom(i) {
  focusPinned = false;
  if (truncatedAt >= 0) { truncatedAt = -1; clearMark(); engine.load(sentences, i); }
  /* Reading from a sentence - by click, by Enter/Space on it, or from the word menu - is the user
     asking to be read to, exactly like Play: record it, so text that arrives later carries on. */
  userWantsPlayback = true;
  lastSpeechError = null; lastSpeechMessage = null;
  engine.play(i);
}

// Character offset of the point inside the sentence span, or -1.
function caretOffsetInSpan(span, x, y) {
  let node = null, off = 0;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    if (p) { node = p.offsetNode; off = p.offset; }
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    if (r) { node = r.startContainer; off = r.startOffset; }
  }
  if (!node || !span.contains(node)) return -1;
  const r2 = document.createRange();
  r2.selectNodeContents(span);
  r2.setEnd(node, off);
  return r2.toString().length;
}

function readFromWord(i, off) {
  if (!playbackAllowed()) return;
  const start = RAText.wordStartAt(sentences[i], off);
  // Click after the last word: begin with the next sentence.
  if (start < 0) { if (i + 1 < sentences.length) playFullFrom(i + 1); return; }
  lastSpeechError = null; lastSpeechMessage = null;
  if (start === 0) { playFullFrom(i); return; }
  const queue = sentences.slice();
  queue[i] = sentences[i].slice(start);
  truncatedAt = i;
  markFrom(i, start);
  engine.load(queue, i);
  userWantsPlayback = true; // reading from a word is a request to be read to, like Play
  engine.play(); // load already positioned at the first part of sentence i
}

// Long file names must not grow the sticky status line: show a shortened name and keep the full text in the tooltip.
function shortName(name, max = 20) {
  if (name.length <= max) return name;
  const m = name.match(/(\.[A-Za-z0-9]{1,5})$/); const ext = m ? m[1] : "";
  const keep = max - ext.length - 1; const head = Math.ceil(keep * 0.6), tail = keep - head;
  return name.slice(0, head) + "\u2026" + (tail > 0 ? name.slice(name.length - ext.length - tail, name.length - ext.length) : "") + ext;
}
/* A speech error stands on the status line until the user acts on it: Play, Stop or a new document.
   Routine progress, recognition lines and file status must not paint over the reason it stopped. */
function setStatusText(msg, title) { if (lastSpeechError) return; progressEl.textContent = msg; if (title !== undefined) progressEl.title = title; }
function setFileStatus(full, shortText) { setStatusText(shortText, full); }

function updateProgress(st) {
  // Transport state sync: one toggle, Stop only when something can stop.
  const tog = document.getElementById("play-toggle");
  if (tog) {
    const mode = st.state === "speaking" ? "pause" : st.state === "paused" ? "resume" : "play";
    tog.dataset.mode = mode === "resume" ? "play" : mode; // resume shows the play glyph
    const cap = mode[0].toUpperCase() + mode.slice(1);
    tog.title = cap + " (Space)";
    tog.setAttribute("aria-label", cap + " (Space)");
    const lbl = tog.querySelector(".tg-label");
    if (lbl) lbl.textContent = cap;
  }
  const stopBtn = document.getElementById("stop");
  /* Stop stays available while the reader is waiting for the rest of a scan: the drained moment is
     exactly when a user would want to cancel the resume, so it must not be the one moment Stop is
     disabled. It goes back to disabled once nothing is playing and nothing is wanted. */
  if (stopBtn) stopBtn.disabled = st.state === "idle" && !userWantsPlayback;
  if (controls) controls.dataset.state = st.state;
  progressEl.removeAttribute("title");
  if (lastSpeechError) {
    setCollapsed(false); // the status line is hidden while collapsed: show the error
    progressEl.textContent = lastSpeechError === "piper-failed"
      ? (lastSpeechMessage ? "Piper stopped: " + lastSpeechMessage + ". Pick a voice to continue." : "Piper stopped (see the Piper note under Voice).")
      : "Speech error: " + lastSpeechError +
      (connNote.startsWith("The online voice stopped") ? " (see the voice notice)." : " — your system may have no speech voices installed.");
  } else {
    // The label counts original sentences, not engine parts. One long sentence can be queued as
    // several parts, and "Sentence 3 of 463" for a 77-sentence document would be wrong: sentenceIndex
    // is the original sentence's index and sentences.length is the original count.
    const sentNow = (typeof st.sentenceIndex === "number" ? st.sentenceIndex : st.index) + 1;
    const sentTotal = sentences.length || st.total;
    progressEl.textContent = st.total
      ? `Sentence ${Math.min(sentNow, sentTotal)} of ${sentTotal} — ${st.state}`
      : "";
  }
  const pct = st.total && st.state !== "idle" ? Math.round(Math.min(st.index + 1, st.total) / st.total * 100) : 0;
  const bar = document.getElementById("progress-bar");
  if (bar) { bar.firstElementChild.style.width = pct + "%"; bar.setAttribute("aria-valuenow", String(pct)); }
  // Overlong sentences are split into several queue entries; highlight the
  // original sentence the current entry belongs to.
  const hi = typeof st.sentenceIndex === "number" ? st.sentenceIndex : st.index;
  sentenceEls.forEach((el, i) => {
    el.classList.toggle("speaking", st.state !== "idle" && i === hi);
    el.classList.toggle("done", st.state !== "idle" && i < hi);
  });
  /* The roving tab stop follows the audio while it plays: the focus ring has to sit on the sentence
     being heard, or a Space after tabbing into the text pauses a sentence the user is not looking at.
     Focus is only pulled when it is already inside the text, so starting playback never steals focus
     from a control, and never once the user has arrowed somewhere else on purpose. The move does not
     scroll: the centring below does. */
  if (st.state === "speaking" && !focusPinned && sentenceEls[hi] && rovingIndex !== hi && textView.contains(document.activeElement)) {
    setRoving(hi, false);
    sentenceEls[hi].focus({ preventScroll: true });
  }
  if (st.state !== "idle" && sentenceEls[hi]) {
    // Centre the active sentence in the space BELOW the sticky player (its height changes
    // with the Settings panel), instead of the whole viewport, so it is never hidden under it.
    const stickyH = getComputedStyle(controls).position === "sticky" && !controls.hidden ? controls.getBoundingClientRect().height : 0;
    const r = sentenceEls[hi].getBoundingClientRect();
    const room = window.innerHeight - stickyH;
    const delta = r.top - stickyH - Math.max(8, (room - r.height) / 2);
    if (Math.abs(delta) > 4) window.scrollBy({ top: delta, behavior: "smooth" });
  }
  if (st.state !== "idle" && sentences.length) scheduleSavePosition(hi);
  if (progressive && st.state !== "speaking") { applyPendingProgressive(); applyProgressive(); }
}

let loadToken = 0;
let lastOcrPages = 0;
/* A scanned PDF is recognised page by page; the text recognised so far is shown while the rest is
   still being recognised, so the first pages can be read instead of waiting for the whole document.
   Nothing is re-rendered while a sentence is being spoken - the waiting text is applied on a pause, a
   stop or the end - so a long recognition never interrupts playback. */
let progressive = null;
/* True when the seam between the text already split and the new text is a blank line, which is the one
   place the splitter is guaranteed to break a sentence whatever follows it. A final full stop is not
   enough: "We spoke with Dr." is a whole sentence on its own and two words inside "Dr. Smith" once the
   next page arrives, so cutting there would make the reader say "Dr." and start again. */
function seamIsParagraphBreak(prev, t) {
  if (!prev || !prev.endsWith("\n")) return false;
  return /^[ \t]*\n/.test(t.slice(prev.length));
}
/* Replace the sentence list with a split of the whole text that has been waiting for a pause.
   The reader may already be speaking what the new split joins into a longer sentence ("We spoke with
   Dr." becoming "We spoke with Dr. Smith before lunch."), so the list is swapped only when nothing is
   speaking, and the playhead is carried over by matching the sentence text rather than the index. */
function applyPendingProgressive() {
  const pr = progressive;
  if (!pr || !pr.pending || pr.token !== loadToken) return;
  if (engine.getState().state === "speaking") return; // wait for the pause: never swap under a voice
  const next = pr.pending;
  pr.pending = null;
  const st = engine.getState();
  const at = typeof st.sentenceIndex === "number" ? st.sentenceIndex : (st.index || 0);
  const wasText = sentences[at] || null;
  sentences = next;
  /* Carry the playhead by text, preferring the same index: a document can repeat a sentence word for
     word, and jumping to the first textual match would take the reader backwards. */
  let idx = Math.min(at, sentences.length - 1);
  if (wasText) {
    if (sentences[at] === wasText) idx = at;
    else {
      let found = sentences.indexOf(wasText, at);
      if (found < 0) found = sentences.lastIndexOf(wasText, Math.max(0, at - 1));
      if (found >= 0) idx = found;
    }
  }
  if (idx < 0) idx = 0;
  renderSentences();
  engine.load(sentences, idx);
  setTransportEnabled(true);
  if (userWantsPlayback && !lastSpeechError) engine.play();
  updateProgress(engine.getState());
}
function applyProgressive() {
  if (!progressive) return;
  const pr = progressive;
  if (pr.token !== loadToken) return;
  const t = pr.text;
  if (!t || t.length <= pr.applied) return;
  const st = engine.getState();
  /* Hand the splitter only the text that is new, when the previous text ended at a sentence boundary
     and the new text still extends it. Everything else is split whole, once. Either way the splitter
     never sees the settled prefix again. */
  let next = null, added = null;
  const cleanBoundary = pr.splitAt > 0 && t.startsWith(pr.seen) && seamIsParagraphBreak(pr.seen, t);
  if (cleanBoundary && sentences.length) {
    const slice = t.slice(pr.splitAt);
    added = slice.trim() ? RAText.splitIntoSentences(slice) : [];
    next = sentences.concat(added);
  } else {
    next = RAText.splitIntoSentences(t);
  }
  /* The whole-text split rewrites sentences that were already handed to the reader (the fallback case,
     and the page edge that joins "Dr." to the next word). Those cannot be appended: hold the new list
     and swap it at the next pause. */
  const rewrites = sentences.length > 0 && !cleanBoundary &&
    next.slice(0, Math.min(next.length, sentences.length)).some((x, i) => x !== sentences[i]);
  if (rewrites) {
    pr.pending = next;
    pr.applied = t.length; pr.seen = t; pr.splitAt = t.length;
    applyPendingProgressive();
    return;
  }
  if (!next.length || next.length <= sentences.length) { pr.applied = t.length; pr.seen = t; pr.splitAt = t.length; return; }
  const had = sentences.length;
  /* Record what was split before anything below can fire a progress event back into this function:
     engine.load and engine.append emit synchronously, and without this the same text was split twice. */
  pr.applied = t.length; pr.seen = t; pr.splitAt = t.length;
  const delta = next.slice(had);
  sentences = next;
  if (!had) {
    renderSentences();
    engine.load(sentences, 0);
  } else {
    appendSentences(had);
    engine.append(delta); // grows the queue; nothing that is playing is touched
    /* The queue ran dry while more pages were still being recognised: if the reader was playing
       because the user asked it to, carry on into the new sentences. */
    if (userWantsPlayback && !lastSpeechError && engine.getState().state === "idle") engine.play();
  }
  setTransportEnabled(true);
  updateProgress(engine.getState());
}
const cancelOcrBtn = document.getElementById("cancel-ocr");
cancelOcrBtn.addEventListener("click", async () => {
  loadToken++;
  cancelOcrBtn.hidden = true;
  await stopOcr();
  resetDocument();
  setStatusText("Text recognition cancelled.");
});

// Initial language for a newly loaded document: detected from its text
// (OCR text for scans), mapped English -> English (United States), Arabic ->
// Arabic (Morocco), French -> French (France). Only at load, when nothing is
// playing, and never over a language the user chose by hand. If the browser
// has no voice for that language the notice says so; no other voice is used.
const DETECTED_LANG = { en: "en-US", ar: "ar-MA", fr: "fr-FR" };
let langNote = "";
let autoMode = false; // the Language control is on Auto: detection picks the language for each loaded document
let manualLang = null; // the user's last manual language (saved), used when detection is uncertain
let docText = ""; // text of the loaded document, kept so choosing Auto can detect it without reloading
function langName(l) { const o = [...langSelect.options].find((x) => x.value === l); return o ? o.textContent : l; }
function applyDetectedLanguage(text, name) {
  langNote = "";
  docText = text;
  if (userChoseLang) return;
  const d = RAText.detectLanguageConfidence(text, 0.5);
  const cur = voiceLang === "en" ? "en-US" : voiceLang;
  if (!d.confident) {
    // Detection is not sure: never guess from the text. Keep the language in use
    // (the saved manual language when there is one, else the current one, English by default).
    const keep = manualLang || cur;
    langNote = "The language of " + name + " could not be detected with confidence, so " + langName(keep) + " is used. Change it with the Language control.";
    if (keep !== cur) { voiceLang = keep; if (!autoMode) langSelect.value = keep; savedVoiceURI = null; }
    populateVoices();
    return;
  }
  const target = DETECTED_LANG[d.lang] || "en-US";
  if (target === cur) { updateVoiceNotice(voiceChoice()); return; } // same language as before: drop the previous document's note from the screen
  voiceLang = target;
  if (!autoMode) langSelect.value = target;
  savedVoiceURI = null;
  langNote = "Detected " + langName(target) + " in " + name + ". Change it with the Language control.";
  populateVoices();
}

async function handleFile(file) {
  if (!file) return;
  // A file that cannot be read is refused before anything is reset: the current document, playback and
  // any scan in progress stay exactly as they were.
  const refused = await checkFile(file);
  if (refused) {
    showFileMsg(refused, "error");
    // With no document loaded, an older "Could not read" line would contradict this message; with one loaded, its status line is still true.
    if (!sentences.length && !/^Loading /.test(progressEl.textContent)) setFileStatus("", "");
    return;
  }
  showFileMsg("", "");
  fileNote = "";
  /* A speech error belongs to the document it stopped, and only opening a different document clears it.
     The decision is made here, at the start of the load, from the file key: the load-completion block below
     also runs at the end of a scan of the SAME document (that is how a scan is handed over), and clearing
     there wiped the notice about half a second after the last page arrived - the exact case v1.0.65 was
     written for. Play and Stop still clear it, as before. */
  const incomingFileKey = RAStore.fileKey(file.name, file.size);
  if (incomingFileKey !== currentFileKey) { lastSpeechError = null; lastSpeechMessage = null; }
  const token = ++loadToken;
  cancelOcrBtn.hidden = true; // a replaced scan load must not leave its Cancel button on screen; OCR shows it again when it starts
  await stopOcr();
  // Drop the previous document before parsing the new file, so Play pressed
  // while the file is still loading can never replay the old document.
  resetDocument();
  /* The key is claimed here, after resetDocument cleared it, so BOTH load branches below have it: the early
     return taken when reading already started during a scan never reached the assignment in the full-load
     path, so nothing was ever saved for such a document and reopening it started at the first sentence.
     The stored position is read here too, before extraction, so the resume value is fixed before any of this
     load's own saves can happen: a position saved mid-scan then serves only a later reopen, and "resumed"
     keeps meaning resumed from a previous session. */
  currentFileKey = incomingFileKey;
  const resumeFrom = await new Promise((r) => RAStore.loadPosition(currentFileKey, r));
  setFileStatus("Loading " + file.name + "…", "Loading " + shortName(file.name) + "…");
  controls.hidden = false;
  try {
    const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
    const isHtml = /\.html?$/i.test(file.name) || file.type === "text/html";
    lastOcrPages = 0;
    progressive = { token: token, text: "", applied: 0, seen: "", splitAt: 0, pending: null };
    const onPartial = (t) => { if (token !== loadToken) return; progressive.text = t; applyProgressive(); };
    const text = isPdf ? await extractPdfText(file, token, onPartial) : isHtml ? await extractHtmlText(file) : await extractTxtText(file);
    if (token !== loadToken) { progressive = null; return; } // replaced or cancelled while loading
    if (fileNote) showFileMsg(fileNote, "note");
    /* Reading started while the scan was still being recognised: keep the queue that is speaking and let
       the rest of the text arrive on the next pause or stop, rather than stopping the reader mid-sentence
       the moment recognition finishes. */
    const startedEarly = progressive && sentences.length > 0 && engine.getState().state === "speaking";
    if (startedEarly) {
      const full = RAText.splitIntoSentences(text);
      applyDetectedLanguage(text, file.name);
      if (full.length > sentences.length) { progressive.text = text; progressive.applied = 0; }
      else progressive = null;
      setFileStatus(`Loaded ${file.name}: ${sentences.length} sentences so far, more still being recognised.`, `Loaded ${shortName(file.name)}: ${sentences.length} sentences so far.`);
      try { window.dispatchEvent(new CustomEvent("ra-doc-loaded")); } catch (e) {}
      return;
    }
    progressive = null;
    sentences = RAText.splitIntoSentences(text);
    if (!sentences.length) {
      resetDocument();
      setCollapsed(false);
      setStatusText("No readable text found in this file.");
      return;
    }
    applyDetectedLanguage(sentences.join(" "), file.name);
    renderSentences();
    const savedIdx = resumeFrom;
    const startAt = savedIdx && savedIdx > 0 && savedIdx < sentences.length ? savedIdx : 0;
    engine.load(sentences, startAt);
    setTransportEnabled(true);
    updateProgress(engine.getState());
    /* A new document is the user moving on: a speech error that stopped the previous one no longer applies.
       That decision was made at the start of this load by comparing file keys (see handleFile); it is NOT
       made here, because this block also runs when the same document finishes a scan. */
    const tailMsg = startAt > 0 ? `resumed at ${startAt + 1} of ${sentences.length}. Press Play.` : `${sentences.length} sentences. Press Play.`;
    setFileStatus(`Loaded ${file.name}: ${tailMsg}`, `Loaded ${shortName(file.name)}: ${tailMsg}`);
    try { window.dispatchEvent(new CustomEvent("ra-doc-loaded")); } catch (e) {}
  } catch (e) {
    // Superseded or cancelled: the newer load (or the Cancel handler) owns the
    // UI and the shared recognition worker. Tearing it down here could kill
    // the new load's worker mid-recognition.
    if (token !== loadToken) return;
    cancelOcrBtn.hidden = true;
    await stopOcr();
    resetDocument();
    setCollapsed(false);
    setStatusText("Could not read that file: " + e.message);
  }
}

// A failed load means no document: stop any current playback and clear the
// engine queue, so Play can never replay a previous document while the
// interface says the new file could not be read (B15).
function resetDocument() {
  truncatedAt = -1; markedEl = null;
  docText = "";
  sentences = [];
  sentenceEls = [];
  currentFileKey = null;
  textView.innerHTML = "";
  userWantsPlayback = false;
  engine.stop();
  engine.load([], 0);
  setTransportEnabled(false);
}

/* ---------- Voices ---------- */

/* First-use recommendation (per view, never saved): outside Edge, offer an on-device opt-in voice (Piper)
   for the chosen language. Accepting only selects it; the explicit download step still follows. */
let recoDismissed = false, autoSelecting = false, recoTok = 0;
function isEdgeBrowser() { return /\bEdg(e|A|iOS)?\//.test(navigator.userAgent || ""); }
function updateRecommendation(voices) {
  let box = document.getElementById("voice-reco");
  if (!box) {
    box = document.createElement("div"); box.id = "voice-reco"; box.className = "hint"; box.setAttribute("role", "status"); box.hidden = true; box.style.cssText = "flex-wrap:wrap;gap:.4rem .6rem;align-items:center;margin:.4rem 0";
    const ctl = document.getElementById("controls"); (ctl && ctl.parentNode ? ctl.parentNode.insertBefore(box, ctl.nextSibling) : voiceNotice.parentNode.insertBefore(box, voiceNotice.nextSibling)); /* in page flow under the sticky player, so the offer never grows the sticky area */
  }
  const rec = window.RATTS.recommendVoice(voices, savedVoiceURI, voiceLang, isEdgeBrowser());
  ++recoTok;
  if (!rec.voice || recoDismissed) { box.innerHTML = ""; delete box.dataset.recoKey; box.hidden = true; box.style.display = "none"; return; }
  const t = document.createElement("span"); t.style.flex = "1 1 100%";
  t.textContent = "Optional: " + rec.voice.name + (rec.accentMapped ? " (British English accent, smaller download; US English Piper voices are in the voice list)" : "") + " runs on your device, but it needs a one-time download before it can speak. Nothing downloads until you press Download now." + (voiceChoice().voice ? " Your current voice keeps working meanwhile." : "") + " ";
  const use = document.createElement("button"); use.type = "button"; use.textContent = "Choose " + rec.voice.name;
  const no = document.createElement("button"); no.type = "button"; no.textContent = "Not now";
  use.onclick = () => { const cur = window.speechSynthesis ? window.speechSynthesis.getVoices() : voices; const i = cur.findIndex((v) => v.voiceURI === rec.voice.voiceURI); if (i >= 0) { voiceSelect.value = String(i); voiceSelect.dispatchEvent(new Event("change")); } box.hidden = true; box.style.display = "none"; };
  no.onclick = () => { recoDismissed = true; box.hidden = true; box.style.display = "none"; };
  // Already downloaded (verified sizes in this extension's storage): Piper becomes the default voice.
  // Never saved as a manual choice, never fetches; if it is missing, the offer below is shown instead.
  const tok = ++recoTok, startVal = voiceSelect.value, synth = window.speechSynthesis;
  const stored = synth && typeof synth.piperStored === "function" ? synth.piperStored(rec.voice) : Promise.resolve(false);
  stored.then((ok) => {
    if (tok !== recoTok || recoDismissed) return; /* "Not now" pressed while this check was pending: do not bring the offer back */
    /* The old offer stays on screen until this check finishes, then is swapped in one step (no blank flicker on voice-list refreshes). */
    if (ok && !savedVoiceURI && !voiceTouched && voiceSelect.value === startVal && voices.indexOf(rec.voice) >= 0) {
      box.innerHTML = ""; delete box.dataset.recoKey; box.hidden = true; box.style.display = "none";
      autoSelecting = true; autoVoiceURI = rec.voice.voiceURI;
      try { voiceSelect.value = String(voices.indexOf(rec.voice)); engine.setVoice(rec.voice); voiceSelect.dispatchEvent(new Event("change")); } finally { autoSelecting = false; }
      updateVoiceNotice(voiceChoice());
    } else if (!ok && !savedVoiceURI) {
      const key = rec.voice.name + "|" + (rec.accentMapped ? 1 : 0) + "|" + voices.length;
      /* Same offer already on screen: keep its buttons (a refresh must not swap the node under a click). */
      if (!(box.dataset.recoKey === key && !box.hidden && box.childNodes.length === 3)) { box.replaceChildren(t, use, no); box.dataset.recoKey = key; }
      box.hidden = false; box.style.display = "flex";
    } else { box.innerHTML = ""; delete box.dataset.recoKey; box.hidden = true; box.style.display = "none"; }
  });
}

function populateVoices() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  const choice = window.RATTS.chooseVoice(voices, savedVoiceURI || autoVoiceURI, voiceLang);
  voiceSelect.innerHTML = "";
  const listed = voices
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => window.RATTS.voiceMatches(v, voiceLang));
  engine.setLang(voiceLang);
  if (!voices.length) {
    const def = document.createElement("option");
    def.value = "";
    def.textContent = "Default (voices unavailable)";
    voiceSelect.appendChild(def);
  } else if (!listed.length || choice.savedMissing || choice.needsChoice || !choice.voice) {
    const none = document.createElement("option");
    none.value = "";
    none.textContent = choice.savedMissing ? "Selected voice unavailable" : (choice.needsChoice || listed.some(({ v }) => v.optIn)) ? "Choose a voice" : "No voices for this language";
    voiceSelect.appendChild(none);
  }
  listed.forEach(({ v, i }) => {
    const opt = document.createElement("option");
    opt.value = String(i);
    const where = v.localService === false ? "online" : "local";
    opt.textContent = `${v.name} (${v.lang}, ${where})`;
    voiceSelect.appendChild(opt);
  });
  if (choice.voice) {
    voiceSelect.value = String(voices.indexOf(choice.voice));
    engine.setVoice(choice.voice);
  } else if (voices.length) {
    // Never keep speaking with a voice of another language, or silently
    // swap the user's chosen voice for another one.
    engine.setVoice(null);
  }
  updateVoiceNotice(choice);
  updateRecommendation(voices);
  voiceSelect.onchange = () => {
    if (!autoSelecting) { voiceTouched = true; autoVoiceURI = null; }
    if (autoSelecting) return; // default pick of an already downloaded voice: not a saved manual choice
    const i = voiceSelect.value === "" ? -1 : parseInt(voiceSelect.value, 10);
    savedVoiceURI = i >= 0 ? voices[i].voiceURI : null;
    engine.setVoice(i >= 0 ? voices[i] : null);
    connNote = connNote.startsWith("The online voice stopped") ? "" : connNote;
    updateVoiceNotice(voiceChoice());
    scheduleSaveSettings();
  };
}

const langSelect = document.getElementById("language");
langSelect.addEventListener("change", (e) => {
  autoVoiceURI = null; voiceTouched = false;
  savedVoiceURI = null;
  if (e.target.value === "auto") {
    // Back to Auto: detection applies again (to the loaded document, if any). The playing queue is not touched.
    autoMode = true; userChoseLang = false; langNote = "";
    RAStore.saveSettings({ lang: "auto" });
    if (docText) applyDetectedLanguage(docText, "this document"); else populateVoices();
    return;
  }
  autoMode = false; userChoseLang = true; langNote = ""; // manual choice wins over document detection from now on
  voiceLang = e.target.value;
  manualLang = e.target.value;
  RAStore.saveSettings({ lang: e.target.value, manualLang: e.target.value });
  populateVoices();
});

if (window.speechSynthesis) {
  populateVoices();
  window.speechSynthesis.onvoiceschanged = populateVoices;
  // Firefox can populate the voice list without a voiceschanged event that
  // page scripts observe; poll briefly so the list and the online-voice
  // notice settle to the real state.
  [250, 1000, 3000].forEach((ms) => setTimeout(populateVoices, ms));
}

/* ---------- Wiring ---------- */

dropZone.addEventListener("click", (e) => {
  if (e.target !== fileInput) fileInput.click();
});
dropZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") fileInput.click();
});
fileInput.addEventListener("change", () => handleFile(fileInput.files[0]));
dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("dragover");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
// A file dropped anywhere else on the page must not make the browser open it and leave the reader.
const isFileDrag = (e) => !!(e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, "Files") >= 0);
window.addEventListener("dragover", (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (!dropZone.contains(e.target)) e.dataTransfer.dropEffect = "none";
});
window.addEventListener("drop", (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (!dropZone.contains(e.target)) showFileMsg("Drop the file inside the box above, or click it to choose a file.", "info");
});
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  handleFile(e.dataTransfer.files[0]);
});

// The player is visible before a file is chosen (voice, language, speed and pitch can be set
// first); the transport buttons need a loaded document, so they stay disabled until one loads.
function setTransportEnabled(on) {
  ["play-toggle", "prev", "next"].forEach((id) => { const b = document.getElementById(id); if (b) b.disabled = !on; });
}
setTransportEnabled(false);

/* Whether the reader should be playing, as the user last asked: set when Play or Resume is pressed,
   cleared when Pause or Stop is pressed and when a new document is loaded. Text arriving later
   resumes playback only while this is still true, so a reader that was stopped stays stopped. */
let userWantsPlayback = false;
// Single stateful transport toggle (Play / Pause / Resume in one button).
// Mode, label and icon are synced from engine state in updateProgress().
function togglePlayback() {
  focusPinned = false; // an explicit play/pause request means "read me what is playing", so focus follows again
  const stNow = engine.getState();
  if (stNow.state === "speaking") { userWantsPlayback = false; engine.pause(); return; }
  if (stNow.state === "paused") { if (playbackAllowed()) { userWantsPlayback = true; engine.resume(); } return; } // gated like old Play: unavailable voice blocks with the notice, never switches voice
  if (!sentences.length) return; // no document loaded yet: nothing to play
  if (!playbackAllowed()) return;
  lastSpeechError = null; lastSpeechMessage = null;
  if (truncatedAt >= 0 && stNow.state === "idle") { const k = truncatedAt; truncatedAt = -1; clearMark(); engine.load(sentences, k); }
  userWantsPlayback = true;
  engine.play();
}
// Every play/pause/resume request goes through here, the Space key included, so the record of what
// the user asked for stays true whichever control they used.
document.getElementById("play-toggle").addEventListener("click", togglePlayback);
function stopPlayback() {
  /* Stop saves where the user stopped. engine.stop() sets its index to 0, so the position is read first, and
     it is the sentence index rather than the queue index: a sentence past the chunk cap is queued as several
     parts, and a queue index can point past the end of the sentence list. Stop while already idle saves
     nothing, so it cannot wipe a stored position. */
  const stNow = engine.getState();
  focusPinned = false;
  const stopAt = typeof stNow.sentenceIndex === "number" ? stNow.sentenceIndex : stNow.index;
  lastSpeechError = null; userWantsPlayback = false; engine.stop();
  if (stNow.state !== "idle" && currentFileKey && sentences.length && typeof stopAt === "number") { lastPosSave = Date.now(); RAStore.savePosition(currentFileKey, stopAt); }
  updateProgress(engine.getState());
}
document.getElementById("stop").addEventListener("click", stopPlayback);
// Compact layout: icon-only transport buttons keep their names for screen readers;
// the Settings button shows or hides the language/speed/pitch/voice rows.
document.querySelectorAll(".transport button:not(.collapse-toggle)").forEach((b) => b.setAttribute("aria-label", b.textContent.trim()));
// Collapse the whole player to a slim strip (this page view only, not saved).
const collapseBtn = document.getElementById("toggle-collapse");
function setCollapsed(v) {
  controls.classList.toggle("collapsed", v);
  document.body.classList.toggle("player-collapsed", v); // hides drop-zone/privacy callout: collapsed = transport + text only
  collapseBtn.setAttribute("aria-expanded", String(!v));
  const t = v ? "Expand the player" : "Collapse the player";
  collapseBtn.title = t; collapseBtn.setAttribute("aria-label", t);
}
collapseBtn.addEventListener("click", () => setCollapsed(!controls.classList.contains("collapsed")));
const settingsBtn = document.getElementById("toggle-settings");
settingsBtn.addEventListener("click", () => {
  const open = controls.classList.toggle("settings-open");
  settingsBtn.setAttribute("aria-expanded", String(open));
});
// Text size: this page view only, not saved anywhere.
let readSize = 1.0625; // matches --read-size in reader.css
function setReadSize(v) { readSize = Math.max(0.85, Math.min(2, v)); document.documentElement.style.setProperty("--read-size", readSize + "rem"); }
document.getElementById("size-down").addEventListener("click", () => setReadSize(readSize - 0.125));
document.getElementById("size-up").addEventListener("click", () => setReadSize(readSize + 0.125));
document.getElementById("prev").addEventListener("click", () => engine.prev());
document.getElementById("next").addEventListener("click", () => engine.next());

// Keyboard shortcuts (reader page only; skipped while typing in a control):
// Space toggles play/pause/resume, arrows move a sentence, Escape stops.
document.addEventListener("keydown", (e) => {
  // A sentence span's own keydown handler already acted on this event
  // (Enter/Space seek); without this guard a Space on a focused sentence
  // would seek AND immediately toggle pause here.
  if (e.defaultPrevented) return;
  const tag = e.target && e.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  /* Buttons and links own their Space/Enter activation: stealing Space here suppressed the
     voice-list download ring's cancel-click (Space keyup on a focused button never fired)
     and could start playback instead. Arrows and Escape stay global even on a focused button. */
  if ((e.key === " " || e.key === "Spacebar" || e.key === "Enter") && (tag === "BUTTON" || tag === "A")) return;
  if (e.key === " " || e.key === "Spacebar") {
    e.preventDefault();
    togglePlayback(); // the toolbar's path, so Space counts as the user's intent too
  } else if (e.key === "ArrowLeft") { e.preventDefault(); engine.prev(); }
  else if (e.key === "ArrowRight") { e.preventDefault(); engine.next(); }
  else if (e.key === "Escape") { stopPlayback(); }
});

rateInput.addEventListener("input", () => {
  document.getElementById("rate-value").textContent = parseFloat(rateInput.value).toFixed(1) + "×";
  engine.setRate(parseFloat(rateInput.value));
  scheduleSaveSettings();
});
pitchInput.addEventListener("input", () => {
  document.getElementById("pitch-value").textContent = parseFloat(pitchInput.value).toFixed(1);
  engine.setPitch(parseFloat(pitchInput.value));
  scheduleSaveSettings();
});

// Restore saved settings (local only: rate, pitch, voice - never text).
RAStore.loadSettings((s) => {
  if (s.rate !== null) {
    rateInput.value = String(s.rate);
    document.getElementById("rate-value").textContent = s.rate.toFixed(1) + "×";
    engine.setRate(s.rate);
  }
  if (s.pitch !== null) {
    pitchInput.value = String(s.pitch);
    document.getElementById("pitch-value").textContent = s.pitch.toFixed(1);
    engine.setPitch(s.pitch);
  }
  if (s.voiceURI) savedVoiceURI = s.voiceURI;
  manualLang = s.manualLang;
  // Saved language mode: a manual language stays selected; Auto stays on Auto. Nothing saved: today's behaviour.
  if (s.lang === "auto") { autoMode = true; langSelect.value = "auto"; }
  else if (s.lang) { userChoseLang = true; voiceLang = s.lang; langSelect.value = s.lang; }
  populateVoices();
});

engine.on("state", (st) => {
  updateProgress(st);
  // Pausing saves the exact sentence now (the 1.5 s throttle would keep an older one).
  if (st.state === "paused" && currentFileKey && sentences.length) { lastPosSave = Date.now(); RAStore.savePosition(currentFileKey, typeof st.sentenceIndex === "number" ? st.sentenceIndex : st.index); }
});
engine.on("progress", updateProgress);
engine.on("end", (st) => {
  updateProgress(st);
  // Read to the end: a reload starts from the top again, not from the last sentence.
  if (currentFileKey && sentences.length) RAStore.savePosition(currentFileKey, 0);
});
engine.on("voiceError", (e) => {
  // The voice itself failed (Piper). Keep its cause even when the failure superseded its own utterance.
  if (e && e.error === "piper-failed") { lastSpeechError = "piper-failed"; lastSpeechMessage = e.message || null; userWantsPlayback = false; }
});
engine.on("error", (e) => {
  // A Piper voice fails with its own cause. A generic native error can arrive after it (the shim keeps a
  // native synthesiser underneath for pause/resume), and it must not overwrite the cause the user can act on.
  if (lastSpeechError === "piper-failed" && e.error !== "piper-failed") { updateProgress(e.state || engine.getState()); return; }
  lastSpeechError = e.error || "unknown";
  lastSpeechMessage = e.error === "piper-failed" ? (e.message || null) : null;
  /* A voice that failed is not a queue that ran dry: end the intent here, so the next page of text
     cannot retry playback into the same error. Pressing Play again asks for it afresh. */
  userWantsPlayback = false;
  const cur = voiceChoice().voice;
  if (cur && cur.localService === false && e.error !== "piper-failed") {
    connNote = "The online voice stopped (connection problem or the voice service is unavailable). Position kept: " +
      "check the connection and press Play to continue from this sentence, or choose another voice.";
    populateVoices();
  }
  updateProgress(e.state || engine.getState());
});

// Connection changes: refresh the voice list on every change. Nothing is
// switched or restarted automatically: a lost connection pauses reading only
// when an online voice is in use, and after reconnecting the user presses
// Play or Resume.
window.addEventListener("offline", () => {
  const cur = voiceChoice().voice;
  const usingOnline = cur && cur.localService === false;
  if (usingOnline && engine.getState().state === "speaking") engine.pause();
  connNote = usingOnline
    ? "Connection lost. Reading is paused on the online voice. Reconnect and press Resume, or choose a local voice."
    : "Connection lost. Online voices may not work until it returns; local voices are unaffected.";
  populateVoices();
});
window.addEventListener("online", () => {
  connNote = "Connection restored. The voice list was refreshed; nothing was restarted. Press Play or Resume to continue.";
  populateVoices();
  [1000, 3000].forEach((ms) => setTimeout(populateVoices, ms));
});
