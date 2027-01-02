/*
 * ReadAloud shared text utilities.
 * Pure functions, no DOM or browser API access, so they can run in
 * content scripts, extension pages and Node unit tests.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    root.RAText = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Collapse runs of whitespace, drop zero-width chars.
  function normalizeWhitespace(text) {
    if (typeof text !== "string") return "";
    return text
      .replace(/[​‎‏⁠﻿]/g, "")
      .replace(/[\t ]+/g, " ")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Join hyphenated line breaks common in PDF extraction ("exam-\nple" -> "example").
  function dehyphenate(text) {
    return text.replace(/(\w)-[ \t]*\n(\w)/g, "$1$2");
  }

  // Turn a flat extracted string into readable text, keeping paragraph breaks.
  function normalizeExtractedText(text) {
    // Control characters and U+FFFD (binary or broken-encoding debris) are not speakable; \n and \t stay.
    var t = String(text || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]/g, "");
    return normalizeWhitespace(dehyphenate(t));
  }

  var ABBREVIATIONS = [
    "Mr", "Mrs", "Ms", "Dr", "Prof", "Sr", "Jr", "St", "vs", "etc", "e.g",
    "i.e", "No", "Fig", "Eq", "Vol", "pp", "Jan", "Feb", "Mar", "Apr",
    "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec"
  ];

  var ABBREVIATIONS = [
    // English
    "Mr", "Mrs", "Ms", "Dr", "Prof", "Sr", "Jr", "St", "vs", "etc", "e.g",
    "i.e", "No", "Fig", "Eq", "Vol", "pp", "Jan", "Feb", "Mar", "Apr",
    "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec",
    // French
    "M", "MM", "Mme", "Mmes", "Mlle", "Mlles", "Me", "Pr", "Cie", "cf",
    "env", "av", "janv", "févr", "avr", "juil", "sept", "déc", "p", "ex",
    "n°", "art", "chap", "fig", "éd", "Mgr", "St", "Ste", "boul"
  ];
  // Arabic titles written with a period before a name: د. (doctor) and
  // أ.د. (professor doctor). Other Arabic abbreviations are not protected.
  var ARABIC_TITLES = ["أ\\.د", "د"];

  var PROTECT = "\uE000";
  var PARA = "\uE001";
  var PROTECT_Q = "\uE002"; // "?" inside a web address
  var PROTECT_X = "\uE003"; // "!" inside a web address
  var PROTECT_A = "\uE004"; // Arabic question mark inside a web address
  // Abbreviations that can also end a sentence ("... pears, etc. The next day"): the period is
  // protected only when the next word does not look like the start of a new sentence.
  // etc: any capital letter after it starts a new sentence. The others: only a common
  // sentence-opening word does, so "St. Louis", "Dec. 5" and "Jr. Smith" stay whole.
  var ENDABLE_ANY_CAPITAL = ["etc"];
  var ENDABLE_STARTERS = ["St", "Ste", "Sr", "Jr", "No", "Jan", "Feb", "Mar", "Apr", "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec"];
  var SENTENCE_STARTERS = "The|A|An|I|He|She|It|We|You|They|This|That|These|Those|There|Then|Here|In|On|At|After|Before|When|While|If|But|And|So|My|Our|His|Her|Its|Their|Your|Today|Yesterday|Tomorrow|However|Also|Now|Next|Some|Many|Most|All|Each|Every|Le|La|Les|Un|Une|Il|Elle|Nous|Vous|Ils|Elles|Je|Mais|Puis|Ensuite|Dans|Pour|Ce|Cette|Ces";

  // Mark periods that must not end a sentence (abbreviations, decimals,
  // initials). Used by both the Segmenter path and the regex fallback.
  function protectNonBoundaries(clean) {
    // Web addresses: "?", "!" and the Arabic question mark inside one are part of it, not a sentence
    // end. Each space-free word is looked at once (no nested scans, so long words stay fast).
    clean = clean.replace(/\S+/g, function (w) {
      if (w.indexOf("?") < 0 && w.indexOf("!") < 0 && w.indexOf("\u061F") < 0) return w;
      var hasScheme = /^(?:[(\["'\u201C\u2018]*)(?:https?:\/\/|www\.)/i.test(w);
      if (!hasScheme && w.indexOf(".") < 0 && w.indexOf("/") < 0) return w;
      // Trailing sentence punctuation stays outside the address.
      var end = w.length;
      while (end > 0 && ".,;:!?)]'\u201D\u2019\u061F".indexOf(w.charAt(end - 1)) >= 0) end--;
      var core = w.slice(0, end), tail = w.slice(end);
      if (hasScheme) return core.replace(/\?/g, PROTECT_Q).replace(/!/g, PROTECT_X).replace(/\u061F/g, PROTECT_A) + tail;
      // No scheme (example.com/a?b=1): only a mark glued to the next character counts.
      return core.replace(/\?(?=[A-Za-z0-9%&=_-])/g, PROTECT_Q).replace(/!(?=[A-Za-z0-9%&=_-])/g, PROTECT_X).replace(/\u061F(?=[A-Za-z0-9%&=_-])/g, PROTECT_A) + tail;
    });
    ABBREVIATIONS.forEach(function (abbr) {
      var esc = abbr.replace(/\./g, "\\.");
      var after = "";
      if (ENDABLE_ANY_CAPITAL.indexOf(abbr) >= 0) after = "(?!\\s+\\p{Lu})";
      else if (ENDABLE_STARTERS.indexOf(abbr) >= 0) after = "(?!\\s+(?:" + SENTENCE_STARTERS + ")(?![\\p{L}\\p{N}]))";
      var re = new RegExp("(^|[^\\p{L}\\p{N}])" + esc + "\\." + after, "gu");
      clean = clean.replace(re, function (m, pre) { return pre + abbr + PROTECT; });
    });
    ARABIC_TITLES.forEach(function (t) {
      var re = new RegExp("(^|[^\\p{L}\\p{N}])(" + t + ")\\.(?=\\s+[\\u0600-\\u06FF])", "gu");
      clean = clean.replace(re, function (m, pre, abbr) { return pre + abbr.replace(/\\/g, "").split(".").join(PROTECT) + PROTECT; });
    });
    clean = clean.replace(/(\d)\.(\d)/g, "$1" + PROTECT + "$2");
    // Initials in names ("J. R. Tolkien"): a standalone capital + period
    // before another capital is not a sentence end.
    clean = clean.replace(/\b([A-Z])\.(?=\s+[A-Z])/g, "$1" + PROTECT);
    return clean;
  }

  // Pick the segmentation locale for a paragraph. Priority: Arabic, French,
  // English. Arabic when Arabic-script letters are a third or more of the
  // letters; French when French-only letters or common French function
  // words show up; otherwise English.
  function detectLanguage(text, arabicShare) {
    var letters = (text.match(/\p{L}/gu) || []).length;
    if (!letters) return "en";
    var arabic = (text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
    if (arabic / letters >= (arabicShare || 0.33)) return "ar";
    var accents = (text.match(/[àâçéèêëîïôûùüÿœæÀÂÇÉÈÊËÎÏÔÛÙÜŸŒÆ]/g) || []).length;
    var fr = (text.toLowerCase().match(/\b(le|la|les|des|une|est|dans|pour|avec|sont|nous|vous|ils|elle|qui|que|pas|sur|mais|ou|où|et|du|au|aux|ce|cette|ces|il|je|tu|de|en|un)\b/g) || []).length;
    var en = (text.toLowerCase().match(/\b(the|and|is|are|was|were|of|to|in|that|it|for|with|as|on|this|have|has|not|but)\b/g) || []).length;
    if (accents >= 2 && fr >= en) return "fr";
    if (fr >= 3 && fr > en * 1.5) return "fr";
    return "en";
  }

  // Same verdict as detectLanguage plus a confidence flag, so a caller can tell
  // "detected" from "guessed". Not confident: very short text, a French verdict
  // that rests on accent letters alone or on weak word evidence (Old English
  // letters such as ae and oe look like French accents), English with no English
  // function word at all, or English with more French than English function words. detectLanguage itself is unchanged
  // (the sentence segmenter uses it).
  function detectLanguageConfidence(text, arabicShare) {
    // Decomposed accents (e + combining mark) would hide French evidence: judge the composed form.
    if (typeof text.normalize === "function") text = text.normalize("NFC");
    var lang = detectLanguage(text, arabicShare);
    var letters = (text.match(/\p{L}/gu) || []).length;
    if (letters < 12) return { lang: lang, confident: false };
    if (lang === "ar") return { lang: lang, confident: true };
    var low = text.toLowerCase();
    var accents = (text.match(/[àâçéèêëîïôûùüÿœæÀÂÇÉÈÊËÎÏÔÛÙÜŸŒÆ]/g) || []).length;
    var fr = (low.match(/\b(le|la|les|des|une|est|dans|pour|avec|sont|nous|vous|ils|elle|qui|que|pas|sur|mais|ou|où|et|du|au|aux|ce|cette|ces|il|je|tu|de|en|un)\b/g) || []).length;
    var en = (low.match(/\b(the|and|is|are|was|were|of|to|in|that|it|for|with|as|on|this|have|has|not|but)\b/g) || []).length;
    if (lang === "fr") return { lang: lang, confident: (fr >= 3 && fr > en * 1.5) || (accents >= 2 && fr >= 2 && fr > en) };
    // English needs positive evidence: no listed English or French word at all is not a confident verdict.
    return { lang: lang, confident: en >= 1 && en >= fr };
  }

  var segmenters = {};
  function getSegmenter(lang) {
    if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
    if (!segmenters.hasOwnProperty(lang)) {
      try { segmenters[lang] = new Intl.Segmenter(lang, { granularity: "sentence" }); }
      catch (e) { segmenters[lang] = null; }
    }
    return segmenters[lang];
  }

  // A segment made only of closing quotes/brackets belongs to the sentence
  // before it (He said "Stop." / « Bonjour. »).
  var MARKS_ONLY = /^[.,;:!?\u2026\u061F\u060C]+$/;
  var CLOSER_START = /^[»"'”’)\]]+/;
  // Emoji standing alone after the end punctuation ("We won! 🎉 Next.") close the sentence before.
  var EMOJI_START = /^(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\p{Regional_Indicator})[\p{Extended_Pictographic}\p{Regional_Indicator}\u200D\uFE0F\u20E3\u{1F3FB}-\u{1F3FF}]*(?=\s|$)/u;

  // A note mark right after the end punctuation ("source.[1] The next point") belongs to the
  // sentence before it: the segmenter breaks inside it, so move the mark back.
  function mergeNoteMarks(pieces) {
    var out = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i];
      var sup = out.length && /[.!?\u2026\u061F]$/.test(out[out.length - 1]) && piece.match(/^[\u00B9\u00B2\u00B3\u2070-\u2079]+/);
      if (sup) {
        out[out.length - 1] += sup[0];
        piece = piece.slice(sup[0].length).replace(/^\s+/, "");
        if (!piece) continue;
      }
      if (out.length && /[.!?\u2026\u061F][\[(]$/.test(out[out.length - 1])) {
        var m = piece.match(/^\d{1,3}[\])](?:\[\d{1,3}\])*/);
        if (m) {
          out[out.length - 1] += m[0];
          piece = piece.slice(m[0].length).replace(/^\s+/, "");
          if (!piece) continue;
        }
      }
      out.push(piece);
    }
    return out;
  }

  function mergeClosers(pieces) {
    var out = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i];
      var m = piece.match(CLOSER_START);
      if (!m && out.length && /[.!?\u2026\u061F][\"'\u201D\u2019\u00BB)\]]*\s*$/.test(out[out.length - 1])) m = piece.match(EMOJI_START);
      if (out.length && m) {
        out[out.length - 1] += m[0];
        piece = piece.slice(m[0].length);
        if (!piece.trim()) continue;
      }
      out.push(piece);
    }
    return out;
  }

  function segmentParagraph(par) {
    var seg = getSegmenter(detectLanguage(par));
    if (!seg) return null;
    var raw = [];
    var it = seg.segment(par)[Symbol.iterator]();
    for (var r = it.next(); !r.done; r = it.next()) raw.push(r.value.segment);
    return mergeNoteMarks(mergeClosers(raw));
  }

  /*
   * Split text into sentences. Uses Intl.Segmenter (sentence granularity)
   * with the locale picked per paragraph, Arabic then French then English,
   * when the browser provides it; otherwise a regex splitter on . ! ? …
   * and the Arabic question mark. In both paths common English and French
   * abbreviations, decimals and name initials are protected, and paragraph
   * breaks are hard boundaries.
   */
  function splitIntoSentences(text) {
    var clean = normalizeExtractedText(text);
    if (!clean) return [];
    clean = protectNonBoundaries(clean);
    clean = clean.replace(/\n{2,}/g, PARA).replace(/\n/g, " ");

    var pieces = [];
    var paragraphs = clean.split(PARA);
    for (var p = 0; p < paragraphs.length; p++) {
      var par = paragraphs[p];
      var segs = segmentParagraph(par);
      if (!segs) {
        // Regex fallback. Split after sentence punctuation, including when a
        // closing quote follows it. Parentheses are deliberately excluded.
        segs = mergeNoteMarks(mergeClosers(par.split(new RegExp("(?<=[.!?…؟][\"'”’»]*\\s{1,64})(?=[^\\s\\p{Ll}])", "u"))));
      }
      for (var k = 0; k < segs.length; k++) pieces.push(segs[k]);
    }
    var sentences = [];
    var carry = "";
    for (var i = 0; i < pieces.length; i++) {
      var s = pieces[i].split(PROTECT).join(".").split(PROTECT_Q).join("?").split(PROTECT_X).join("!").split(PROTECT_A).join("\u061F").trim();
      if (s.length === 0) continue;
      // A segment of only sentence marks (a stray "." ahead of an RTL line)
      // is not a sentence: keep it with the sentence that follows.
      if (MARKS_ONLY.test(s)) { carry += s; continue; }
      sentences.push(carry ? carry + " " + s : s);
      carry = "";
    }
    if (carry) {
      if (sentences.length) sentences[sentences.length - 1] += carry;
      else sentences.push(carry);
    }
    return sentences;
  }

  /*
   * Group sentences into utterance-sized chunks. speechSynthesis on some
   * platforms truncates very long utterances, so cap each chunk.
   */
  /* Where to cut an over-long sentence. The first choice is the last space before the cap, as before.
     If the word before that space would leave the chunk ending on a determiner, a preposition or an
     auxiliary, the pause lands in the middle of a phrase ("...the first rank is | reached"), so the cut
     moves back to the previous space, or forward to the next one when going back would leave a chunk
     below the floor. The cut never passes the cap and never moves more than 24 characters either way;
     when neither move is possible the original cut stands, so the worst case is the old chunking. */
  var CHUNK_FLOOR = 150, CHUNK_SHIFT = 24;
  var CUT_TAIL_WORDS = { the:1, a:1, an:1, this:1, that:1, these:1, those:1, my:1, your:1, his:1, her:1,
    its:1, our:1, their:1, some:1, any:1, no:1, every:1, each:1, either:1, neither:1, such:1, another:1,
    many:1, much:1, few:1, several:1, all:1, both:1, half:1,
    of:1, in:1, on:1, at:1, to:1, for:1, with:1, by:1, from:1, into:1, about:1, over:1, under:1,
    between:1, through:1, during:1, without:1, within:1, upon:1, across:1, against:1, among:1,
    around:1, behind:1, toward:1, towards:1, per:1, via:1, than:1, as:1,
    is:1, are:1, was:1, were:1, be:1, been:1, being:1, am:1, has:1, have:1, had:1, having:1,
    do:1, does:1, did:1, will:1, would:1, shall:1, should:1, can:1, could:1, may:1, might:1, must:1, ought:1 };
  function lastWordBefore(text, at) {
    var head = text.slice(0, at).replace(/\s+$/, "");
    var i = head.lastIndexOf(" ");
    return head.slice(i + 1).replace(/[^A-Za-z'\u2019-]/g, "").toLowerCase();
  }
  function chooseCut(text, cap) {
    /* A clause mark inside the window is the best place to break: the last piece of the chunk then ends
       on punctuation and keeps its continuation intonation instead of ending on a bare word. Falls
       through to the word-edge rule when the window holds no clause mark at or above the floor. */
    var best = -1, m, head = text.slice(0, cap + 1), re = /[,;:\u2013\u2014]\s/g;
    while ((m = re.exec(head))) { var k = m.index + 1; if (k >= CHUNK_FLOOR && k <= cap) best = k; }
    if (best > 0) return best;
    var cut = text.lastIndexOf(" ", cap);
    if (cut <= 0) return cut;
    /* Step back over a run of words that would strand a phrase, while the whole move stays inside the
       budget: one step can land on another preposition ("in", "to"), which is the same fault again. */
    var at = cut;
    while (CUT_TAIL_WORDS[lastWordBefore(text, at)]) {
      var back = text.lastIndexOf(" ", at - 1);
      if (!(back > 0 && back >= CHUNK_FLOOR && cut - back <= CHUNK_SHIFT)) break;
      at = back;
    }
    if (at !== cut) return at;
    var fwd = text.indexOf(" ", cut + 1);
    if (fwd > 0 && fwd <= cap && fwd - cut <= CHUNK_SHIFT) return fwd;
    return cut;
  }
  function chunkSentences(sentences, maxChars) {
    var cap = maxChars || 260;
    var chunks = [];
    var current = "";
    (sentences || []).forEach(function (s) {
      if (!s) return;
      if (s.length > cap) {
        // Hard-split an overlong sentence at the last space before the cap.
        var rest = s;
        while (rest.length > cap) {
          var cut = chooseCut(rest, cap);
          if (cut <= 0) cut = cap;
          if (current) { chunks.push(current); current = ""; }
          chunks.push(rest.slice(0, cut).trim());
          rest = rest.slice(cut).trim();
        }
        current = current ? current + " " + rest : rest;
      } else if ((current ? current.length + 1 : 0) + s.length > cap) {
        if (current) chunks.push(current);
        current = s;
      } else {
        current = current ? current + " " + s : s;
      }
    });
    if (current) chunks.push(current);
    return chunks;
  }

  // Map each chunk back to the index of its first sentence (for highlighting).
  function chunkWithSentenceIndex(sentences, maxChars) {
    var chunks = chunkSentences(sentences, maxChars);
    var result = [];
    var cursor = 0;
    chunks.forEach(function (chunk) {
      var idx = cursor;
      var remaining = chunk;
      while (cursor < sentences.length && remaining.indexOf(sentences[cursor]) === 0) {
        remaining = remaining.slice(sentences[cursor].length).trim();
        cursor++;
      }
      result.push({ text: chunk, sentenceIndex: idx });
    });
    return result;
  }

  /*
   * Multi-column PDF pages: decide whether text items form two columns and,
   * if so, partition them (stream order preserved within each column).
   * The gutter between columns is the largest gap in sorted item x positions;
   * it must be wide, land in the page's middle band, and leave items on both
   * sides. Anything weaker returns a single column (unchanged behavior).
   */
// A recognised line that ends without sentence punctuation and is followed by
  // a line in the other script (Arabic vs Latin) is a separate item (heading,
  // caption, bilingual pair), so the pair becomes a paragraph break.
  function splitOnScriptSwitch(text) {
    const lines = (text || "").split("\n");
    const script = (l) => {
      const ar = (l.match(/[\u0600-\u06FF]/g) || []).length, la = (l.match(/[A-Za-z]/g) || []).length;
      return ar === 0 && la === 0 ? "" : ar > la ? "ar" : "la";
    };
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      out.push(lines[i]);
      const a = script(lines[i]), nextLine = lines[i + 1];
      if (i + 1 < lines.length && lines[i].trim() && nextLine.trim() && a && script(nextLine) && a !== script(nextLine) && !/[.!?\u061F\u2026:;]["'\u201D\u00BB)]*\s*$/.test(lines[i])) out.push("");
    }
    return out.join("\n");
  }

  function continuesGlyph(a, b) {
    // b starts exactly where a ends, and one of the two is a short Latin run (a ligature glyph such as "fi"), with or without the word's tail after it.
    if (!a || !a.str || !b.str || !touchesNext(a, b)) return false;
    var short = /^[A-Za-z\u00C0-\u024F\uFB00-\uFB06]{1,3}[.,;:!?]?$/;
    var letter = /[A-Za-z\u00C0-\u024F\uFB00-\uFB06]$/;
    return (short.test(b.str) && letter.test(a.str)) || (short.test(a.str) && /^[A-Za-z\u00C0-\u024F]/.test(b.str));
  }
  function splitColumns(items) {
    var positioned = [], prevP = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it && it.transform && it.str && it.str.trim()) {
        // A short run glued to the previous one on the same line (a ligature glyph) is not the start of a column.
        if (!continuesGlyph(prevP, it)) positioned.push(it.transform[4]);
        prevP = it;
      }
    }
    if (positioned.length < 4) return [items];
    var small = positioned.length < 8; // flyers and title pages: 2 to 3 long lines per column
    var sorted = positioned.slice().sort(function (a, b) { return a - b; });
    var best = 0, gutter = 0;
    for (var j = 1; j < sorted.length; j++) {
      var gap = sorted[j] - sorted[j - 1];
      if (gap > best) { best = gap; gutter = (sorted[j] + sorted[j - 1]) / 2; }
    }
    var span = sorted[sorted.length - 1] - sorted[0];
    var center = (gutter - sorted[0]) / (span || 1);
    if (best < 40 || center < 0.2 || center > 0.8) return [items];
    var left = [], right = [], prevSide = null, prevK = null;
    for (var k = 0; k < items.length; k++) {
      var item = items[k];
      var isRight = !!(item && item.transform && item.transform[4] >= gutter);
      if (item && item.transform && item.str && item.str.trim()) {
        if (prevK && continuesGlyph(prevK, item)) isRight = prevSide;
        prevSide = isRight; prevK = item;
      }
      if (isRight) right.push(item);
      else left.push(item);
    }
    var leftText = left.filter(function (i) { return i.str && i.str.trim(); }).length;
    var rightText = right.filter(function (i) { return i.str && i.str.trim(); }).length;
    if (small) {
      // Few lines are split only when they look like text columns: every line long, each column's lines starting at the same x.
      if (leftText < 2 || rightText < 2) return [items];
      var lo = [1e9, -1e9, 1e9, -1e9];
      for (var q = 0; q < items.length; q++) {
        var qi = items[q];
        if (!qi || !qi.str || !qi.str.trim() || !qi.transform) continue;
        if (qi.str.trim().length < 30) return [items];
        var qx = qi.transform[4], side = qx >= gutter ? 2 : 0;
        if (qx < lo[side]) lo[side] = qx;
        if (qx > lo[side + 1]) lo[side + 1] = qx;
      }
      if (lo[1] - lo[0] > 6 || lo[3] - lo[2] > 6) return [items];
    } else {
      if (leftText < 4 || rightText < 4) return [items];
      // A table is not a text column: its rows start items at three or more x positions that many rows share. Two columns of text have two.
      var starts = [], pv = null;
      for (var w = 0; w < items.length; w++) {
        var wi = items[w];
        if (!wi || !wi.transform || !wi.str || !wi.str.trim()) continue;
        var wfs = Math.abs(wi.transform[3]) || 10;
        var cont = pv && pv.width > 0 && wi.width > 0 && Math.abs(pv.transform[5] - wi.transform[5]) < 0.5 * wfs && wi.transform[4] >= pv.transform[4] - 0.01 && wi.transform[4] - (pv.transform[4] + pv.width) <= 0.8 * wfs;
        if (!cont) starts.push(wi.transform[4]);
        pv = wi;
      }
      var xs = starts.sort(function (x, y) { return x - y; }), groups = [];
      for (var z = 0; z < xs.length; z++) {
        if (groups.length && xs[z] - groups[groups.length - 1].last <= 6) { groups[groups.length - 1].n++; groups[groups.length - 1].last = xs[z]; }
        else groups.push({ n: 1, last: xs[z] });
      }
      var topN = 0, strong = 0;
      for (var g = 0; g < groups.length; g++) if (groups[g].n > topN) topN = groups[g].n;
      for (var g2 = 0; g2 < groups.length; g2++) if (groups[g2].n >= 0.5 * topN && groups[g2].n >= 4) strong++;
      if (strong >= 3) return [items];
    }
    // A right-to-left page (Arabic, Hebrew) is read from the right-hand column first.
    var rtl = 0, ltr = 0;
    for (var m = 0; m < items.length; m++) {
      var str = (items[m] && items[m].str) || "";
      rtl += (str.match(/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g) || []).length;
      ltr += (str.match(/[A-Za-z]/g) || []).length;
    }
    return rtl > ltr ? [right, left] : [left, right];
  }

  /*
   * Repair visual-order Arabic produced by some PDF text layers (common in
   * browser print-to-PDF output): glyphs are stored as Arabic presentation
   * forms in display order, one glyph per text item. Detect lines dominated
   * by presentation forms and restore logical order: multi-space runs (word
   * boundaries from real space items) are protected, single spaces between
   * glyph items removed, the line reversed, and presentation forms folded
   * back to standard letters with Unicode NFKC. Lines without presentation
   * forms pass through unchanged, so ordinary LTR text and already-logical
   * RTL text (e.g. from web pages) are untouched. Lines mixing substantial
   * Latin content with visual-order Arabic are deliberately NOT reversed
   * (whole-line reversal would corrupt them); they pass through with a
   * console.debug note instead.
   */
  // True when the last line of one PDF page and the first line of the next are one sentence
  // cut by the page break: the last line has no end punctuation (and is not a bare page number)
  // and the next line starts with a lowercase letter or a letter of a script without capitals.
  /* Running headers, running footers and page numbers are furniture, not prose: read aloud they turn
     every page into "RFC 9110 HTTP Semantics June 2022". They are recognised by where they sit and by
     how often the same line comes back, never by being short or by containing digits.
     items: [{ text, y, h, page }] - one entry per text line, y the baseline in PDF points with the
     origin at the bottom of the page, h the page height, page the page number.
     Returns { drop: [indices into items], rules: {index: rule} }. Nothing else in the document changes. */
  var FURNITURE_BAND = 0.15;   // a line this close to the top or bottom edge can be furniture: real running heads and footers sit inside the outer eighth of the page (an A4 footer at 2.5 cm is 12.5% of the height)
  var FURNITURE_MIN_LINES = 5; // a page with fewer lines than this is not stripped (a title page, a cover)
  var FURNITURE_MIN_PAGES = 3; // a line has to come back on this many pages before it can be furniture
  var FURNITURE_SHARE = 0.5;   // ...and on this share of the pages that have lines at all
  var FURNITURE_HEAD_MAX = 40;
  var FURNITURE_NARROW = 0.10; // the outer tenth: repetition alone is enough there // a running head that changes per chapter is short; a content line is not
  function furnitureKey(text) {
    return String(text || "").toLowerCase()
      .replace(/\d+/g, "#")          // page numbers, dates, edition numbers: the number is what changes
      .replace(/\s+/g, " ")
      .replace(/[\s\u00a0]+/g, " ")
      .replace(/^[\s\-\u2013\u2014\u00b7\u2022|.,:;]+/, "")
      .replace(/[\s\-\u2013\u2014\u00b7\u2022|.,:;]+$/, "")
      .replace(/#+/g, "#")
      .trim();
  }
  /* A line that is nothing but a page number, in any of the shapes real documents use. */
  function isPageNumber(text) {
    var t = String(text || "").trim();
    if (!t) return false;
    if (/^(page\s*)?#(\s*(of|\/)\s*#)?$/i.test(t.replace(/\d+/g, "#"))) return true;      // 3, Page 3, 3 of 12, 3/12
    if (/^[\-\u2013\u2014\s]*(page\s*)?#(\s*(of|\/)\s*#)?[\-\u2013\u2014\s]*$/i.test(t.replace(/\d+/g, "#"))) return true; // - 3 -
    if (/^[ivxlcdm]{1,7}$/i.test(t) && /^[ivxlc]+$/i.test(t.replace(/[ivx]/gi, ""))) return true; // roman numerals i, ii, iv, xii
    return false;
  }
  /* A header or a footer stands alone in the margin; the first line of a column is part of the text block
     and sits the normal line spacing from the line below it. That gap, not the distance from the page edge,
     is what separates furniture from content in a two-column paper whose columns start near the top. */
  var FURNITURE_ISOLATION = 1.5; // the nearest line must be at least this many normal line gaps away
  function pageLeading(items, page) {
    var ys = [];
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].page === page && typeof items[i].y === "number") ys.push(items[i].y);
    ys.sort(function (a, b) { return b - a; });
    var gaps = [];
    for (var j = 1; j < ys.length; j++) { var d = ys[j - 1] - ys[j]; if (d > 1) gaps.push(d); }
    if (!gaps.length) return 0;
    gaps.sort(function (a, b) { return a - b; });
    return gaps[Math.floor(gaps.length / 2)];
  }
  /* Nearest line on the same page, computed once per page (sorted by y) instead of a scan per candidate:
     a document of a few hundred pages has tens of thousands of lines, and the per-candidate scan made this
     the slowest part of opening one. */
  function nearestGaps(items) {
    var byPage = {}, gaps = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.y !== "number") continue;
      (byPage[it.page] = byPage[it.page] || []).push(i);
    }
    Object.keys(byPage).forEach(function (pg) {
      var list = byPage[pg].slice().sort(function (a, b) { return items[b].y - items[a].y; });
      for (var k = 0; k < list.length; k++) {
        var up = k > 0 ? items[list[k - 1]].y - items[list[k]].y : Infinity;
        var dn = k + 1 < list.length ? items[list[k]].y - items[list[k + 1]].y : Infinity;
        gaps[list[k]] = Math.min(up, dn);
      }
    });
    return gaps;
  }
  function isolated(items, idx, page, leading, gaps) {
    if (!leading) return true;
    var d = gaps && gaps[idx] !== undefined ? gaps[idx] : Infinity;
    return d >= leading * FURNITURE_ISOLATION;
  }
  /* The text block of a page: the longest run of lines that follow each other at the page's normal line
     spacing. Lines above or below that run are in the margins, whatever their distance from the edge, which
     is how a document that prints its header 12 or 19 percent down the page is still recognised. */
  function blockOutside(items, page, leading) {
    var idx = [], out = {};
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].page === page && typeof items[i].y === "number") idx.push(i);
    if (idx.length < 3 || !leading) return out;
    idx.sort(function (a, b) { return items[b].y - items[a].y; });
    var best = 0, bestLen = 0, run = 0;
    for (var k = 1; k < idx.length; k++) {
      var gap = items[idx[k - 1]].y - items[idx[k]].y;
      if (gap <= leading * 1.5) { run++; if (run > bestLen) { bestLen = run; best = k - run; } } else run = 0;
    }
    if (bestLen < 2) return out;
    var first = best, last = best + bestLen;
    for (var j = 0; j < first; j++) out[idx[j]] = 1;
    for (var m = last + 1; m < idx.length; m++) out[idx[m]] = 1;
    return out;
  }
  function stripRunningFurniture(items) {
    var drop = [], rules = {}, groups = {}, pagesSeen = {}, pageCount = 0, i;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !String(it.text || "").trim()) continue;
      if (pagesSeen[it.page] === undefined) { pagesSeen[it.page] = 0; pageCount++; }
      pagesSeen[it.page]++;
    }
    /* A page counts only when it has enough lines to have a body. */
    var bodyPages = {}, bodyCount = 0, pageLines = {};
    for (i = 0; i < items.length; i++) { var q0 = items[i]; if (q0 && String(q0.text || "").trim()) pageLines[q0.page] = (pageLines[q0.page] || 0) + 1; }
    Object.keys(pageLines).forEach(function (pg) {
      bodyPages[pg] = pageLines[pg] >= FURNITURE_MIN_LINES;
      if (bodyPages[pg]) bodyCount++;
    });
    for (i = 0; i < items.length; i++) {
      var it2 = items[i];
      if (!it2 || !String(it2.text || "").trim()) continue;
      if (!bodyPages[it2.page]) continue;
      var h = it2.h || 0, y = it2.y;
      if (typeof y !== "number" || !h) continue;
      if (y > h * FURNITURE_BAND && y < h * (1 - FURNITURE_BAND)) continue; // not in a margin band
      var key = furnitureKey(it2.text);
      if (!key) continue;
      var g = groups[key] || (groups[key] = { pages: {}, count: 0, pagesList: [] });
      if (g.pages[it2.page] === undefined) { g.pages[it2.page] = 1; g.count++; g.pagesList.push(it2.page); } else g.pages[it2.page]++;
    }
    var gaps = nearestGaps(items);
    var leading = {}, leadPages = {};
    for (i = 0; i < items.length; i++) {
      var lp = items[i];
      if (!lp || leadPages[lp.page] !== undefined) continue;
      leadPages[lp.page] = 1;
      leading[lp.page] = pageLeading(items, lp.page);
    }
    /* Furniture is the topmost or the bottommost line of its page. A number that stands alone in the middle
       of a page is a formula, a table cell or a footnote mark, not a page number. */
    var edgeLine = {}, edgePages = {};
    for (i = 0; i < items.length; i++) {
      var e1 = items[i];
      if (!e1 || !String(e1.text || "").trim() || typeof e1.y !== "number" || edgePages[e1.page] !== undefined) continue;
      edgePages[e1.page] = 1;
      var top = -1, bot = -1;
      for (var q2 = 0; q2 < items.length; q2++) {
        var e2 = items[q2];
        if (!e2 || e2.page !== e1.page || !String(e2.text || "").trim() || typeof e2.y !== "number") continue;
        if (top < 0 || e2.y > items[top].y) top = q2;
        if (bot < 0 || e2.y < items[bot].y) bot = q2;
      }
      /* The first two and the last two lines of the page: a footer with a figure caption below it is still the
         footer, and the whole-line rules that use this set need the exact same text on half the pages, so the
         second line is safe here (it is the prefix rule, which looks at the top line only, that is not). */
      var order = [];
      for (var q3 = 0; q3 < items.length; q3++) if (items[q3] && items[q3].page === e1.page && String(items[q3].text || "").trim() && typeof items[q3].y === "number") order.push(q3);
      order.sort(function (a, b) { return items[b].y - items[a].y; });
      for (var t2 = 0; t2 < 2 && t2 < order.length; t2++) edgeLine[order[t2]] = 1;
      for (var b2 = 0; b2 < 2 && b2 < order.length; b2++) edgeLine[order[order.length - 1 - b2]] = 1;
    }
    /* Page numbers are dropped as a class: once three pages of the document carry a bare number in a margin,
       a bare number in a margin is that document's page number, even on the one page where it is split off
       from the rest of the footer and stands alone. */
    var numberPages = {}, numberPageCount = 0;
    for (i = 0; i < items.length; i++) {
      var np = items[i];
      if (!np || !String(np.text || "").trim() || !bodyPages[np.page]) continue;
      if (typeof np.y !== "number" || !np.h) continue;
      if (np.y > np.h * FURNITURE_BAND && np.y < np.h * (1 - FURNITURE_BAND)) continue;
      if (!isPageNumber(np.text)) continue;
      if (!edgeLine[i]) continue; /* a lone number mid-page is a formula or a table cell, not a page number */
      if (!isolated(items, i, np.page, leading[np.page], gaps)) continue;
      if (numberPages[np.page] === undefined) { numberPages[np.page] = 1; numberPageCount++; }
    }
    /* A line can be part of the same furniture and still be laid out as its own line on one page (a header
       split in two, a footer split from its page number). Such a fragment is dropped when it is a piece of a
       line that repeats on enough pages: it has to be at least eight characters, so a stray "5" or "iv" in
       the margin of one page is not enough to match a running head. */
    var frequent = [];
    Object.keys(groups).forEach(function (k) { var g = groups[k]; if (g.count >= FURNITURE_MIN_PAGES && g.count >= bodyCount * FURNITURE_SHARE) frequent.push(k); });
    var outside3 = {}, blockPages = {};
    for (i = 0; i < items.length; i++) {
      var bp = items[i];
      if (!bp || blockPages[bp.page] !== undefined) continue;
      blockPages[bp.page] = 1;
      var bo = blockOutside(items, bp.page, leading[bp.page]);
      Object.keys(bo).forEach(function (k) { outside3[k] = 1; });
    }
    for (i = 0; i < items.length; i++) {
      var it3 = items[i];
      if (!it3 || !String(it3.text || "").trim()) continue;
      if (!bodyPages[it3.page]) continue;
      var h3 = it3.h || 0, y3 = it3.y;
      if (typeof y3 !== "number" || !h3) continue;
      if (!edgeLine[i]) continue; /* only the first or the last line of a page can be running furniture */
      var outside = outside3[i];
      var inBand = y3 <= h3 * FURNITURE_BAND || y3 >= h3 * (1 - FURNITURE_BAND);
      if (!outside && !inBand) continue;
      var k3 = furnitureKey(it3.text);
      /* A line that is part of a text block is normally left alone; that is what keeps a column heading near
         the top of a page. In the outer tenth of the page, though, a line that comes back on half the pages
         with the same words is the running head even when the body starts close under it, which is how a
         tightly set book prints "Introduction 2" a few points above the first line. */
      var inNarrow = y3 < h3 * (FURNITURE_NARROW) || y3 > h3 * (1 - FURNITURE_NARROW);
      if (!outside && !isolated(items, i, it3.page, leading[it3.page], gaps) && !inNarrow) continue;
      var g3 = groups[k3];
      if (!g3) continue;
      var text3 = String(it3.text).trim();
      var pn3 = isPageNumber(text3);
      /* A piece of the furniture counts as furniture when it is a prefix or a suffix of a line that repeats:
         a header split into "RFC 9110 HTTP Semantics" and "June 2022", a footer split from its page number. */
      var frag = false, fragMin = pn3 ? 4 : 8;
      if (k3.length >= fragMin) {
        for (var fi = 0; fi < frequent.length && !frag; fi++) {
          var f = frequent[fi];
          if (f === k3) continue;
          if (f.indexOf(k3) === 0 || k3.indexOf(f) === 0) frag = true;
          else if (f.length >= fragMin && f.slice(-k3.length) === k3) frag = true;
        }
      }
      /* Only a page number may be matched as a fragment. A general fragment rule was tried on a two-column
         paper and it ate section headings ("3.2 Attention", "5.4 Regularization") and a footnote, because a
         short heading at the top of a column is a prefix of nothing that repeats but still looks like a
         fragment of one; a wrong drop costs the reader a line of the document, so the rule stays narrow. */
      if (pn3) {
        if (numberPageCount >= FURNITURE_MIN_PAGES || frag) { drop.push(i); rules[i] = "page-number"; }
        continue;
      }
      /* The key has to contain a word: a bare number that repeats in a margin is not a running head, it is a
         piece of a page number or a reference fragment that happens to end in a year. */
      var hasWord = /[a-z]/.test(k3);
      if (hasWord && g3.count >= FURNITURE_MIN_PAGES && g3.count >= bodyCount * FURNITURE_SHARE) { drop.push(i); rules[i] = "running"; continue; }
      /* A running head that changes per chapter never reaches the share above, but it does come back on
         several pages in a row and it is short. A content line that repeats on three pages in a row and is
         short enough to be a running head is not something these documents contain; the band and the
         length are what keep a real sentence out of this rule. */
      if (hasWord && text3.length <= FURNITURE_HEAD_MAX && g3.pagesList.length >= FURNITURE_MIN_PAGES) {
        var list = g3.pagesList.slice().sort(function (a, b) { return a - b; });
        var run = 1, best = 1;
        for (var z = 1; z < list.length; z++) { run = (list[z] === list[z - 1] + 1) ? run + 1 : 1; if (run > best) best = run; }
        if (best >= FURNITURE_MIN_PAGES) { drop.push(i); rules[i] = "running-head"; }
      }
    }
    /* A running head sometimes shares its line with the start of the text ("Introduction 3 1.1 Coverage"), so
       there is no whole line to drop. Its words are the same on every page and they sit at the front of one of
       the first two lines, or at the back of one of the last two: strip that repeated run of words and keep
       whatever follows. Done on the text of those few lines, so it costs one pass per page, not a word map. */
    var replace = {};
    (function () {
      var cand = [], seenPage = {};
      for (var e = 0; e < items.length; e++) {
        if (!bodyPages[items[e] && items[e].page] || !String((items[e] || {}).text || "").trim()) continue;
        if (!seenPage[items[e].page]) seenPage[items[e].page] = [];
        seenPage[items[e].page].push(e);
      }
      Object.keys(seenPage).forEach(function (pg) {
        var list = seenPage[pg].slice().sort(function (a, b) { return items[b].y - items[a].y; });
        /* Only the front of the page: a footer that shares its line with text is already caught by the whole-line
           rule, and stripping the end of the last lines was tried on a real document and took the tail of body
           sentences with it ("ordinary prose." off the end of six lines), so the back is not done at all. */
        /* Only the topmost line. A second line is where the body starts, and a body line whose digits vary per
           page ("Body line 4 of page 3") masks to the same key on every page, so a rule that looks at the
           second line strips real text. Tried, caught by a test, removed. */
        if (list.length) cand.push({ i: list[0], front: true });
      });
      var mask = function (w) { return String(w).toLowerCase().replace(/\d+/g, "#"); };
      var words = function (t) { return String(t).trim().split(/\s+/); };
      var counts = {};
      cand.forEach(function (c) {
        var ws = words(items[c.i].text);
        /* A running head can be one word: a book that prints "Introduction" at the top of every page of a
           chapter and its page number on the next line. One word is only allowed when it is long enough not
           to be an article or a stray token, and it still has to repeat on half the pages. */
        var top = Math.min(8, ws.length);
        for (var n = 1; n <= top; n++) {
          var run = c.front ? ws.slice(0, n) : ws.slice(ws.length - n);
          var key = (c.front ? "f:" : "b:") + run.map(mask).join(" ");
          if (key.length < (n === 1 ? 12 : 10)) continue;
          var g = counts[key] || (counts[key] = { pages: {}, count: 0, n: n, front: c.front });
          if (g.pages[items[c.i].page] === undefined) { g.pages[items[c.i].page] = 1; g.count++; }
        }
      });
      Object.keys(counts).forEach(function (key) {
        var g = counts[key];
        if (g.count < FURNITURE_MIN_PAGES || g.count < bodyCount * FURNITURE_SHARE) return;
        cand.forEach(function (c) {
          if (c.front !== g.front || replace[c.i] !== undefined) return;
          var ws = words(items[c.i].text);
          if (ws.length < g.n) return;
          var run = g.front ? ws.slice(0, g.n) : ws.slice(ws.length - g.n);
          if ((g.front ? "f:" : "b:") + run.map(mask).join(" ") !== key) return;
          var rest = g.front ? ws.slice(g.n).join(" ") : ws.slice(0, ws.length - g.n).join(" ");
          if (!rest) { drop.push(c.i); rules[c.i] = "running-head"; return; } /* the whole line was the head */
          replace[c.i] = rest;
        });
      });
    })();
    var seen = {}, uniq = [];
    for (var d2 = 0; d2 < drop.length; d2++) if (!seen[drop[d2]]) { seen[drop[d2]] = 1; uniq.push(drop[d2]); }
    return { drop: uniq, rules: rules, replace: replace };
  }
  function continuesAcrossPages(prev, next) {
    prev = (prev || "").trim(); next = (next || "").trim();
    if (!prev || !next) return false;
    if (!/\p{L}/u.test(prev)) return false;
    // A page number ("12", "Page 3", "3 of 10") at the end of the page or at the top of the next one: never join through it.
    const pn = /^\W*(?:page|p\.|pg\.?|seite|p\u00E1gina|\u0635\u0641\u062D\u0629)?\s*\p{Nd}+(?:\s*(?:of|\/|de|von)\s*\p{Nd}+)?\W*$/iu;
    // A page number line is short; a longer string is never one, and testing it would be quadratic on a long run of spaces.
    if ((prev.length <= 120 && pn.test(prev)) || (next.length <= 120 && pn.test(next))) return false;
    if (/[.!?\u2026:;\u061F\u06D4\u061B\u3002\uFF01\uFF1F"'\u201C\u201D\u2018\u2019)\]\u00BB]$/.test(prev)) return false;
    const c = next.match(/^[\s"'\u201C\u2018(\[\u00AB]*(\p{L})/u);
    return !!c && c[1] === c[1].toLowerCase();
  }
  function fixVisualOrderRtl(text) {
    var lines = String(text).split("\n");
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var presentation = (line.match(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
      var standard = (line.match(/[\u0600-\u06FF]/g) || []).length;
      if (presentation === 0 || presentation < standard) continue;
      // Conservative fallback: reversing reorders the whole line, so a line
      // with substantial Latin content (mixed text) would be corrupted, not
      // repaired. Only reverse when Latin content is incidental (a short
      // token like "PDF" inside an Arabic line). Mixed lines pass through
      // unchanged: imperfect glyph forms, but never reordered text.
      var latin = (line.match(/[A-Za-z0-9]/g) || []).length;
      if (latin > 4 && latin * 10 > presentation) {
        if (typeof console !== "undefined" && console.debug) {
          console.debug("ReadAloud: mixed RTL/Latin line left unreversed (" + latin + " latin, " + presentation + " presentation-form chars)");
        }
        continue;
      }
      // Reverse the order of text items, never the characters inside one:
      // pdf.js may group several glyphs (or a Latin word) in a single item,
      // and those are already in logical order internally. Single spaces
      // separate items; runs of 2+ spaces mark word boundaries (real space
      // items) and are protected as sentinels before the item split.
      var tokens = line.replace(/\s{2,}/g, " \u0000 ").split(" ").reverse();
      for (var t = 0; t < tokens.length; t++) {
        // Sentence punctuation of an RTL line renders at the visual start of
        // its item; move it back to the end after reversal (".PDF" -> "PDF.").
        tokens[t] = tokens[t].replace(/^([.,;:!?\u061F\u060C])(\S+)$/, "$2$1");
      }
      var fixed = tokens.join("");
      if (fixed.normalize) fixed = fixed.normalize("NFKC");
      lines[i] = fixed.replace(/\u0000/g, " ").replace(/\s+/g, " ").trim();
    }
    return lines.join("\n");
  }

  /*
   * Repair the reversed lam-alef of the Arabic definite article. Some PDF
   * text layers (and the OCR of the same pages) store the article as alef,
   * hamza-alef, lam instead of alef, lam, hamza-alef: "\u0627\u0623\u0644" where "\u0627\u0644\u0623"
   * belongs. A hamza-alef never follows an alef inside an Arabic word, so the
   * transposition is unambiguous. It fires only where the alef begins a word
   * or follows a run of prefix letters (\u0648 \u0628 \u0641 \u0643 \u0644) that itself begins a word;
   * a word-final letter before an alef is a different defect (a lost space)
   * and is deliberately left alone. Characters are only moved, never added or
   * removed, so the length is preserved; if it ever is not, the text comes
   * back unchanged. Every substitution is reported to the optional audit
   * callback so a run can be counted and reviewed instead of rewritten
   * silently.
   */
  var ARABIC_LETTER = /[\u0621-\u064A\u0671-\u06D3\u0640]/;
  var LAM_ALEF_PREFIX = /[\u0648\u0628\u0641\u0643\u0644]/;
  function fixLamAlefOrder(text, audit) {
    if (typeof text !== "string") return "";
    if (text.indexOf("\u0627\u0623") < 0 && text.indexOf("\u0627\u0625") < 0 && text.indexOf("\u0627\u0622") < 0) return text;
    var out = text.replace(/(\u0627)([\u0623\u0625\u0622])(\u0644)/g, function (m, alef, hamza, lam, offset, whole) {
      var j = offset - 1;
      var before;
      if (j < 0) before = "";
      else if (LAM_ALEF_PREFIX.test(whole.charAt(j))) {
        var k = j;
        while (k > 0 && LAM_ALEF_PREFIX.test(whole.charAt(k - 1))) k--;
        before = k > 0 ? whole.charAt(k - 1) : "";
      } else before = whole.charAt(j);
      if (before !== "" && ARABIC_LETTER.test(before)) return m;
      if (typeof audit === "function") {
        audit({
          offset: offset,
          before: m,
          after: alef + lam + hamza,
          prev: offset > 0 ? whole.charAt(offset - 1) : "",
          context: whole.slice(Math.max(0, offset - 20), offset + 20)
        });
      }
      return alef + lam + hamza;
    });
    if (out.length !== text.length) {
      if (typeof console !== "undefined" && console.debug) {
        console.debug("ReadAloud: lam-alef repair skipped, the text length would have changed");
      }
      return text;
    }
    return out;
  }

  /*
   * Text of one PDF line from its positioned items. Some generators (for
   * example wkhtmltopdf) write Arabic as one presentation-form glyph per
   * item with the words left to right but the glyphs of each word in
   * LOGICAL order, so x falls inside a word and jumps right between words.
   * fixVisualOrderRtl expects a fully visual stream (x rising), and reversing
   * such a line flips the letters of every word. When the presentation-form
   * items of a line show that pattern, each falling run of items is put into
   * left-to-right order first so the existing repair gets what it expects.
   * Every other line is joined in stream order, as before.
   */
  var PRESENTATION = /[\uFB50-\uFDFF\uFE70-\uFEFF]/;
  function logicalGlyphRuns(items) {
    var glyphs = 0, falling = 0, rising = 0, lastX = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.str || !it.str.trim() || !it.transform) continue;
      if (PRESENTATION.test(it.str)) glyphs++;
      var x = it.transform[4];
      if (lastX !== null) {
        if (x < lastX - 0.01) falling++;
        else if (x > lastX + 0.01) rising++;
      }
      lastX = x;
    }
    return glyphs >= 2 && falling > 0 && falling >= rising;
  }
  /*
   * Vocalized (tashkeel) Arabic PDFs: some producers (Chrome, LibreOffice)
   * emit every vowel mark as its own zero-width item at a slightly different
   * y, which splits lines and words. Fold each mark-only item into the letter
   * item it sits on (the nearest neighbour in the stream whose x-range holds
   * it) and drop it when none does. Zero-width space and NUL placeholder
   * items are dropped. Other items are returned untouched.
   */
  var MARK_ONLY = /^[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]+$/;
  var EMPTY_ONLY = /^[\u0000\u200B\u200C\u200D\u2060\uFEFF]+$/;
  var SPACE_BEFORE_MARK = /([\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF])[ \u00A0]+([\u064B-\u065F\u0670]+)(?=(.?))/g;
  var MARKS_ANY = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
  function foldMarks(items0) {
    // A mark shown after a space inside one item belongs to the letter before the space; the space was the word break, so it moves behind the mark.
    var items = items0, copied = false;
    for (var q = 0; q < items0.length; q++) {
      var st = items0[q] && items0[q].str;
      if (st && st.indexOf("\u0649\u0644") >= 0 && !/[\u06AD\u06BE\u06C6-\u06C8\u06CC\u06D0\u06D5]/.test(st)) {
        // The lam + alef maqsura ligature glyph (the end of \u0625\u0644\u0649, \u0639\u0644\u0649, \u0628\u0644\u0649) comes out with its two characters in visual order.
        // Alef maqsura never sits inside a word in Arabic, so the pair is always this ligature; Uyghur, Persian and Kurdish letters keep the text as it is.
        if (!copied) { items = items0.slice(); copied = true; }
        st = st.replace(/\u0649\u0644/g, "\u0644\u0649");
        items[q] = Object.assign({}, items0[q], { str: st });
      }
      if (st && st.length > 2 && SPACE_BEFORE_MARK.test(st)) {
        SPACE_BEFORE_MARK.lastIndex = 0;
        if (!copied) { items = items0.slice(); copied = true; }
        items[q] = Object.assign({}, items0[q], { str: st.replace(SPACE_BEFORE_MARK, function (m, l, mk, nx) { return l + mk + (nx && !/\s/.test(nx) ? " " : ""); }) });
      }
      SPACE_BEFORE_MARK.lastIndex = 0;
    }
    var kind = [], marks = [], any = false, i;
    for (i = 0; i < items.length; i++) {
      var s = items[i] && items[i].str;
      kind[i] = 0;
      if (s && !(items[i].width > 0.5)) {
        // zero-width carrier: marks and/or blank filler characters only
        var core = s.replace(/[\s\u0000\u200B-\u200D\u2060\uFEFF]/g, "");
        if (!core) kind[i] = 2;
        else if (MARK_ONLY.test(core)) { kind[i] = 1; marks[i] = core; }
      }
      if (kind[i]) any = true;
    }
    // A blank item with width that is followed at once by a zero-width NUL item is the carrier of a
    // mark (a shadda the font could not map), not a word space.
    for (i = 0; i + 1 < items.length; i++) {
      if (kind[i] || !items[i] || !items[i].str || items[i].str.trim() || !(items[i].width > 0.5)) continue;
      var nx = items[i + 1];
      if (nx && nx.str && nx.str.indexOf("\u0000") >= 0 && !(nx.width > 0.5) && kind[i + 1] === 2 && !nx.hasEOL) { kind[i] = 2; any = true; }
    }
    if (!any) return items;
    var add = {}, eol = {};
    for (i = 0; i < items.length; i++) {
      if (!kind[i]) continue;
      var it = items[i], owner = -1, near = -1;
      for (var k = i - 1; k >= 0 && k >= i - 3 && near < 0; k--) if (!kind[k] && items[k] && items[k].str) near = k;
      if (it.hasEOL && near >= 0) eol[near] = true;
      if (kind[i] !== 1 || !it.transform) continue;
      var x = it.transform[4], y = it.transform[5];
      var cands = [near];
      for (var n = i + 1; n < items.length && n <= i + 3; n++) if (!kind[n] && items[n] && items[n].str) { cands.push(n); break; }
      // The glyph the mark sits over wins (previous item first on a tie: logical streams put a mark
      // after its letter). Otherwise a mark just past the previous item belongs to it; the next item
      // is taken only when it is a single glyph the mark almost touches.
      var ds = [];
      for (var c = 0; c < cands.length; c++) {
        var j = cands[c], cj = j >= 0 ? items[j] : null;
        if (!cj || !cj.transform || Math.abs(cj.transform[5] - y) >= 12) { ds.push(1e9); continue; }
        var cx = cj.transform[4], cw = cj.width || 0;
        ds.push(x < cx ? cx - x : x > cx + cw ? x - cx - cw : 0);
      }
      if (ds[0] === 0) owner = cands[0];
      else if (ds.length > 1 && ds[1] === 0) owner = cands[1];
      else if (ds[0] <= 4) owner = cands[0];
      else if (ds.length > 1 && ds[1] <= 1 && items[cands[1]].str.replace(MARKS_ANY, "").length === 1) owner = cands[1];
      if (owner >= 0) (add[owner] = add[owner] || []).push(marks[i]);
    }
    var out = [];
    for (i = 0; i < items.length; i++) {
      if (kind[i]) continue;
      var o = items[i];
      if (add[i] || (eol[i] && !o.hasEOL)) {
        o = Object.assign({}, o, { str: o.str + (add[i] ? add[i].join("") : "") });
        if (eol[i]) o.hasEOL = true;
      }
      out.push(o);
    }
    return out;
  }

  /*
   * Visual-order line made of positioned items (Chrome print-to-PDF and
   * similar): the items run left to right on the page, Arabic glyphs are
   * stored as presentation forms, and pdf.js has already put the characters
   * INSIDE a multi-character item into logical order. The logical line is
   * the items in reverse order with every item kept intact; runs of Latin
   * letters and digits (items that are not right-to-left) keep their own
   * left-to-right order. Presentation forms are folded to letters with NFKC.
   */
  var RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  var LTR_CHAR = /[A-Za-z0-9]/;
  function visualItemsToLogical(items) {
    var rev = [];
    for (var i = items.length - 1; i >= 0; i--) {
      var t0 = items[i].str || "";
      // a Latin/digit item whose trailing punctuation was stored first: ".PDF" -> "PDF."
      var lead = /^(?=([.,;:!?]+))\1([^\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]*[A-Za-z0-9][^\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]*)$/.exec(t0);
      if (lead) t0 = lead[2] + lead[1];
      // Digit groups separated by spaces ("154 675 622 212") run right to left on screen, so the item holds them in visual order.
      if (/^\d+(?: \d+)+$/.test(t0)) t0 = t0.split(" ").reverse().join(" ");
      rev.push(t0);
    }
    var kind = rev.map(function (t) { return RTL_CHAR.test(t) ? "r" : LTR_CHAR.test(t) ? "l" : "n"; });
    // Bidi mirroring: a bracket in a right-to-left line is drawn with its
    // mirrored glyph, so the item carries the logical character at the
    // mirrored position. Reversing the line therefore puts "(" and ")" at
    // each other's ends ("(AI)" comes out ")AI(", "(note)" comes out
    // ")note("). A bracket item swaps to its pair; brackets inside a longer
    // item (a whole Latin run) are left alone.
    var MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{",
      "\u00AB": "\u00BB", "\u00BB": "\u00AB", "\u2039": "\u203A", "\u203A": "\u2039" };
    function mirrorBrackets(t) {
      return t.length <= 2 && /^[()\[\]{}\u00AB\u00BB\u2039\u203A]+$/.test(t)
        ? t.replace(/[()\[\]{}\u00AB\u00BB\u2039\u203A]/g, function (c) { return MIRROR[c] || c; })
        : t;
    }
    var out = [];
    var j = 0;
    while (j < rev.length) {
      if (kind[j] !== "l") { out.push(mirrorBrackets(rev[j])); j++; continue; }
      var end = j; // last LTR item of this run; neutrals between LTR items belong to it
      for (var k = j + 1; k < rev.length; k++) {
        if (kind[k] === "l") end = k;
        else if (kind[k] === "r") break;
      }
      for (var m = end; m >= j; m--) out.push(mirrorBrackets(rev[m]));
      j = end + 1;
    }
    // Two different spaces can sit in front of a vowel mark here, and they mean opposite things:
    //  - an item that already starts with a space before its marks (" \u064B") carries the WORD
    //    BREAK, and the mark belongs to the letter before it, so the space moves behind the marks;
    //  - an isolated shadda/vowel ligature (U+FC5E-FC63, U+FE70-FE7F) decomposes under NFKC to a
    //    SPACE plus the marks, and that space is part of the glyph, so it is dropped.
    var MARKS_RUN = "[\\u0610-\\u061A\\u064B-\\u065F\\u0670\\u06D6-\\u06ED]";
    var LEAD_SPACE_MARKS = new RegExp("^[ \\u00A0]+(" + MARKS_RUN + "+)");
    var DECOMP_SPACE_MARKS = new RegExp("^[ \\u00A0]+(?=" + MARKS_RUN + ")");
    var folded = [];
    for (var fz = 0; fz < out.length; fz++) {
      var t3 = out[fz];
      if (t3.normalize) {
        var hadSpace = LEAD_SPACE_MARKS.test(t3);
        t3 = t3.normalize("NFKC");
        if (hadSpace) t3 = t3.replace(LEAD_SPACE_MARKS, "$1 ").replace(/\s+/g, " ");
        else t3 = t3.replace(DECOMP_SPACE_MARKS, "");
      }
      folded.push(t3);
    }
    var line = folded.join("");
    if (line.normalize) line = line.normalize("NFKC");
    return line.replace(/\s+/g, " ").trim();
  }
  var SCRIPT_RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  function touchesNext(a, b) {
    if (!a.transform || !b.transform || !a.width || !a.str || !b.str) return false;
    if (/\s$/.test(a.str) || /^\s/.test(b.str)) return false;
    if (/^[.!?\u061F\u2026]+$/.test(a.str)) return false; // a full stop that abuts the next item must stay a sentence end
    if (SCRIPT_RTL.test(a.str) || SCRIPT_RTL.test(b.str)) return false;
    if (Math.abs(a.transform[1]) > 0.01 || Math.abs(b.transform[1]) > 0.01) return false;
    if (Math.abs(a.transform[5] - b.transform[5]) > 0.5 * (Math.abs(a.transform[3]) || 10)) return false;
    var fs = Math.abs(a.transform[3]) || 10, gap = b.transform[4] - (a.transform[4] + a.width);
    return gap > -0.15 * fs && gap < 0.04 * fs;
  }
  // A table row written in visual order: each cell is its own run of glyphs, and the cells follow each other in reading order.
  // Split the row where the next item does not continue the previous one (a gap wider than 0.8 of the font size or a jump back), fix each cell on its own and join the cells with a space.
  function visualCells(items) {
    var cells = [], cur = [], prev = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.str || !it.str.trim()) { cur.push(it); continue; }
      if (prev && it.transform && prev.transform && prev.width > 0 && it.width > 0) {
        var fs = Math.abs(it.transform[3]) || 10, gap = it.transform[4] - (prev.transform[4] + (prev.width || 0));
        if (gap > 0.8 * fs || it.transform[4] < prev.transform[4] - 0.01) { cells.push(cur); cur = []; }
      }
      cur.push(it); prev = it;
    }
    cells.push(cur);
    if (cells.length < 2) return visualItemsToLogical(items);
    var parts = [];
    for (var c = 0; c < cells.length; c++) { var t = visualItemsToLogical(cells[c]); if (t) parts.push(t); }
    return parts.join(" ");
  }
  function lineFromItems(items) {
    if (!logicalGlyphRuns(items)) {
      var pres = 0, latinItems = 0, rising = 0, falling = 0, lastX = null;
      for (var a = 0; a < items.length; a++) {
        var st = items[a].str || "";
        if (PRESENTATION.test(st)) pres++;
        else if (/[A-Za-z]{3,}/.test(st)) latinItems++;
        var xx = items[a].transform ? items[a].transform[4] : null;
        if (xx !== null && lastX !== null && st.trim()) { if (xx > lastX + 0.01) rising++; else if (xx < lastX - 0.01) falling++; }
        if (xx !== null && st.trim()) lastX = xx;
      }
      var multiVisual = false;
      for (var b = 0; b < items.length; b++) {
        var pm = ((items[b].str || "").match(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
        if (pm >= 2) multiVisual = true;
      }
      // Items that pack several presentation forms are whole visual runs: leave them to the older repair.
      if (pres >= 2 && rising > falling && !multiVisual) return visualCells(items);
    }
    var ordered = items;
    if (logicalGlyphRuns(items)) {
      // A line whose x only falls from item to item is one right-to-left run already in reading order (MuPDF-style output):
      // keep the stream order, and join the glyph items without a space unless there is a visible gap.
      var onlyFalling = true, nG = 0, prevIt = null, gaps = [], parts = [];
      for (var f0 = 0; f0 < items.length; f0++) {
        var q0 = items[f0]; if (!q0.str || !q0.str.trim()) continue;
        if (!q0.transform) { onlyFalling = false; break; }
        if (prevIt && q0.transform[4] > prevIt.transform[4] + 0.01) { onlyFalling = false; break; }
        if (PRESENTATION.test(q0.str) && q0.str.trim().length === 1) nG++;
        var gapF = prevIt ? (prevIt.transform[4] - (q0.transform[4] + (q0.width || 0))) : 0;
        if (prevIt) gaps.push(gapF);
        parts.push({ s: q0.str.trim(), gap: gapF, fs: Math.abs(q0.transform[3]) || 10 });
        prevIt = q0;
      }
      // A space goes where the gap is well above this line's usual gap between glyphs of one word (the median gap), with a small floor.
      var joined = "";
      if (onlyFalling && nG >= 2) {
        var sortedG = gaps.slice().sort(function (x, y) { return x - y; });
        var med = sortedG.length ? Math.max(0, sortedG[Math.floor(sortedG.length / 2)]) : 0;
        for (var j0 = 0; j0 < parts.length; j0++) {
          if (j0 > 0 && parts[j0].gap > Math.max(0.08 * parts[j0].fs, 2 * med)) joined += " ";
          joined += parts[j0].s;
        }
      }
      if (onlyFalling && nG >= 2) { joined = joined.normalize ? joined.normalize("NFKC") : joined; return joined.replace(/\s+/g, " ").trim(); }
      // wkhtmltopdf and MuPDF write one presentation-form glyph per item. Inside a run the glyphs fall (reading order);
      // the runs (an Arabic phrase, a Latin name, a number) come left to right on the page. Rebuild the line as: runs from the
      // rightmost to the leftmost, glyphs of a run in stream order, a space only where a visible gap separates two glyphs.
      var segs = [], cur = null, prevT = null, okSeg = true, spacer = false;
      for (var g0 = 0; g0 < items.length; g0++) {
        var q1 = items[g0]; if (!q1.str || !q1.str.trim()) { spacer = true; continue; }
        if (!q1.transform) { okSeg = false; break; }
        var glyph = q1.str.trim().length === 1 && !/[A-Za-z0-9]/.test(q1.str);
        if (!cur || cur.glyph !== glyph || !glyph || q1.transform[4] > prevT.transform[4] + 0.01) { cur = { glyph: glyph, items: [], right: q1.transform[4] + (q1.width || 0) }; segs.push(cur); }
        if (spacer) q1 = Object.create(q1, { sp: { value: true } }); spacer = false;
        cur.items.push(q1); prevT = q1;
      }
      if (okSeg && segs.length) {
        segs.sort(function (a, b) { return b.right - a.right; });
        var gl = [];
        for (var s2 = 0; s2 < segs.length; s2++) { var it2 = segs[s2].items; if (segs[s2].glyph) for (var t2 = 1; t2 < it2.length; t2++) gl.push(it2[t2 - 1].transform[4] - (it2[t2].transform[4] + (it2[t2].width || 0))); }
        gl.sort(function (a, b) { return a - b; });
        var medG = gl.length ? Math.max(0, gl[Math.floor(gl.length / 2)]) : 0;
        var parts = [];
        for (var s1 = 0; s1 < segs.length; s1++) {
          var txt1 = "", pv = null, its = segs[s1].items;
          for (var t1 = 0; t1 < its.length; t1++) {
            var qq = its[t1];
            if (pv && segs[s1].glyph) { var gp = pv.transform[4] - (qq.transform[4] + (qq.width || 0)), fz = Math.abs(qq.transform[3]) || 10; if (qq.sp || (qq.width && gp > Math.max(0.08 * fz, 2 * medG))) txt1 += " "; }
            else if (pv) txt1 += " ";
            txt1 += qq.str.trim(); pv = qq;
          }
          parts.push(txt1);
        }
        var out1 = parts.join(" "); if (out1.normalize) out1 = out1.normalize("NFKC");
        return out1.replace(/\s+/g, " ").trim();
      }
      ordered = [];
      var run = [];
      for (var i = 0; i < items.length; i++) {
        var x = items[i].transform ? items[i].transform[4] : null;
        var px = run.length && run[run.length - 1].transform ? run[run.length - 1].transform[4] : null;
        if (run.length && !(x !== null && px !== null && x < px - 0.01)) {
          ordered = ordered.concat(run.reverse());
          run = [];
        }
        run.push(items[i]);
      }
      ordered = ordered.concat(run.reverse());
    }
    /* Logical-order Arabic text (strings already in reading order, no presentation forms), as written by
       LibreOffice and similar: the items of one line come in left-to-right page order, but a right-to-left line
       reads from its rightmost item. Put the items in descending x so a wrapped or split line keeps its
       start first. Lines that are mostly Latin, or have a single item, are left as they are. */
    if (ordered === items && items.length > 1 && !PRESENTATION.test(items.map(function (q) { return q.str || ""; }).join(""))) {
      var ar = 0, la = 0, positioned = true;
      for (var m = 0; m < items.length; m++) {
        var sm = items[m].str || "";
        ar += (sm.match(/[\u0600-\u06FF]/g) || []).length; la += (sm.match(/[A-Za-z]/g) || []).length;
        if (items[m].str && items[m].str.trim() && !items[m].transform) positioned = false;
      }
      if (positioned && ar > la) {
        // Skip lines that are not one right-to-left run: a sentence end between segments means the segments
        // are placed left to right, and a wide gap between items means table cells.
        var txt = items.filter(function (q) { return q.str && q.str.trim(); });
        // A line whose leftmost item starts with a Latin letter or digit is a left-to-right line with Arabic inside it (for example "Chapter 2: ..."): keep it as it is.
        if (txt.length && /^\s*[A-Za-z0-9]/.test(txt[0].str)) positioned = false;
        for (var v = 0; v < txt.length; v++) {
          if (v > 0 && v < txt.length - 1 && /[.!?\u061F]\s*$/.test(txt[v].str)) { positioned = false; break; }
          if (v > 0 && txt[v].width) {
            var gap = txt[v].transform[4] - (txt[v - 1].transform[4] + (txt[v - 1].width || 0)), fs = Math.abs(txt[v].transform[3]) || 10;
            if (gap > 0.6 * fs) { positioned = false; break; }
          }
        }
      }
      if (positioned && ar > la) {
        // Empty marker items have no position: keep them out of the sort so the comparison stays consistent.
        var withText = [], blanks = [];
        for (var u = 0; u < items.length; u++) (items[u].str && items[u].str.trim() ? withText : blanks).push({ q: items[u], idx: u });
        withText.sort(function (a, b) { var d = b.q.transform[4] - a.q.transform[4]; return Math.abs(d) < 0.01 ? a.idx - b.idx : d; });
        // Items without Arabic letters that sit next to each other (a Latin name, a time such as 11 : 45, digit groups) keep the order
        // the PDF stream gave them: a visual-order stream lists a left-to-right run left to right, and a logical-order stream already
        // lists a right-to-left run in reading order. Only Arabic items are placed by position.
        var recs = withText.concat(blanks);
        for (var a0 = 0; a0 < withText.length; ) {
          if (/[\u0600-\u06FF]/.test(recs[a0].q.str)) { a0++; continue; }
          var b0 = a0 + 1;
          while (b0 < withText.length && !/[\u0600-\u06FF]/.test(recs[b0].q.str)) b0++;
          if (b0 - a0 > 1) { var seg = recs.slice(a0, b0).sort(function (p, q) { return p.idx - q.idx; }); for (var z0 = 0; z0 < seg.length; z0++) recs[a0 + z0] = seg[z0]; }
          a0 = b0;
        }
        ordered = recs.map(function (r) { return r.q; });
      }
    }
    // A zero-width glyph (a Devanagari ligature such as the ksha cluster) is often followed by a space glyph that
    // only carries its advance: same x, and far wider than a real space on this line. That is not a word break.
    // LibreOffice also writes a space glyph with no advance at all. Both are rare, so a cheap scan decides whether
    // this line needs the median space width at all; a line without a candidate keeps its items untouched.
    var hasCandidate = false;
    for (var z0 = 0; z0 < ordered.length && !hasCandidate; z0++) {
      var it0 = ordered[z0], s0 = it0.str || "";
      if (!s0 || s0.trim() !== "" || !it0.transform) continue;
      if (it0.width < 0.1) { hasCandidate = true; break; }
      var pv0 = z0 > 0 ? ordered[z0 - 1] : null;
      if (pv0 && pv0.transform && !pv0.width && Math.abs(pv0.transform[4] - it0.transform[4]) < 0.05 && it0.width > 0) hasCandidate = true;
    }
    if (hasCandidate) {
      var spaceW = [];
      for (var z2 = 0; z2 < ordered.length; z2++) {
        var s2 = ordered[z2].str || "";
        if (s2 && s2.trim() === "" && ordered[z2].width) spaceW.push(ordered[z2].width);
      }
      spaceW.sort(function (a, b) { return a - b; });
      var medSpace = spaceW.length ? spaceW[Math.floor(spaceW.length / 2)] : 0;
      var kept = null, prevK = null;
      for (var z1 = 0; z1 < ordered.length; z1++) {
        var it1 = ordered[z1], s1 = it1.str || "", pv1 = prevK;
        if (s1 && s1.trim() === "" && it1.transform && medSpace > 0 && it1.width < 0.05 * medSpace) {
          if (!kept) kept = ordered.slice(0, z1);
          continue; // no advance at all: not a word break
        }
        if (s1 && s1.trim() === "" && pv1 && pv1.transform && it1.transform && !pv1.width &&
            Math.abs(pv1.transform[4] - it1.transform[4]) < 0.05 && it1.width > 1.5 * medSpace) {
          // The glyph keeps its place; the join must not put a space after it.
          var clone1 = { str: pv1.str, transform: pv1.transform, width: pv1.width, height: pv1.height,
            fontName: pv1.fontName, actualText: pv1.actualText, tightNext: true };
          if (!kept) kept = ordered.slice(0, z1);
          kept[kept.length - 1] = clone1; prevK = clone1;
          continue;
        }
        if (kept) kept.push(it1);
        prevK = it1;
      }
      if (kept) ordered = kept;
    }
    var line = "";
    for (var k = 0; k < ordered.length; k++) {
      var cur = ordered[k];
      line += cur.str;
      var nx = k + 1 < ordered.length ? ordered[k + 1] : null;
      if (cur.tightNext) continue; // the wide space was the advance of this glyph, not a word break
      // A zero-width glyph (a Devanagari ligature) with the next item starting at the same x: the two overlap and
      // belong to one cluster, so no space goes between them.
      if (!cur.width && nx && nx.transform && cur.transform && Math.abs(nx.transform[4] - cur.transform[4]) < 0.05) continue;
      // Items that touch on the same baseline are pieces of one word (a ligature such as "ffi", a Devanagari cluster):
      // join them. Anything else keeps the single space between items.
      if (nx && touchesNext(cur, nx)) continue;
      line += " ";
    }
    return line.trim();
  }

  // Start of the word at a character offset. A click inside a word gives that
  // word's first letter; a click on spaces gives the next word. Returns -1
  // when no word follows the offset in this text.
  function wordStartAt(text, offset) {
    var t = String(text);
    var i = Math.min(Math.max(offset | 0, 0), t.length);
    if (i < t.length && !/\s/.test(t.charAt(i))) {
      while (i > 0 && !/\s/.test(t.charAt(i - 1))) i--;
      return i;
    }
    while (i < t.length && /\s/.test(t.charAt(i))) i++;
    return i < t.length ? i : -1;
  }

  /* ---------- Text file bytes: kind check and encoding ----------
   * sniffUnsupported(bytes) names a binary format the reader cannot read as text (by signature, or by NUL
   * bytes in what is not UTF-16 text). decodeBytes(bytes) never reads a non-UTF-8 file as UTF-8 silently: it
   * returns the text, the encoding it used, how sure that is, and a warning whenever it is not certain. */
  function hasSig(u, sig, at) {
    at = at || 0;
    if (u.length < at + sig.length) return false;
    for (var i = 0; i < sig.length; i++) if (u[at + i] !== sig[i]) return false;
    return true;
  }
  var BINARY_SIGS = [
    [[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0, "a PNG image"],
    [[0xFF, 0xD8, 0xFF], 0, "a JPEG image"],
    [[0x47, 0x49, 0x46, 0x38], 0, "a GIF image"],
    [[0x50, 0x4B, 0x03, 0x04], 0, "a ZIP-based file (DOCX, XLSX, EPUB, ZIP)"],
    [[0x50, 0x4B, 0x05, 0x06], 0, "a ZIP-based file (DOCX, XLSX, EPUB, ZIP)"],
    [[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1], 0, "an older Office document (DOC, XLS, PPT)"],
    [[0x25, 0x50, 0x44, 0x46, 0x2D], 0, "a PDF with a different file extension (rename it to .pdf)"],
    [[0x52, 0x61, 0x72, 0x21], 0, "a RAR archive"],
    [[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C], 0, "a 7-Zip archive"],
    [[0x7F, 0x45, 0x4C, 0x46], 0, "a program file"],
    [[0x52, 0x49, 0x46, 0x46], 0, "an audio, video or image file"],
    [[0x49, 0x44, 0x33], 0, "an audio file"],
    [[0x4F, 0x67, 0x67, 0x53], 0, "an audio file"],
    [[0x66, 0x74, 0x79, 0x70], 4, "a video file"]
  ];
  function sniffUnsupported(bytes) {
    var u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var utf16 = hasSig(u, [0xFF, 0xFE]) || hasSig(u, [0xFE, 0xFF]);
    for (var i = 0; i < BINARY_SIGS.length; i++) if (hasSig(u, BINARY_SIGS[i][0], BINARY_SIGS[i][1])) return BINARY_SIGS[i][2];
    if (!utf16) for (var k = 0; k < u.length; k++) if (u[k] === 0) return "a binary file";
    return null;
  }
  function countMatches(str, re) { var m = str.match(re); return m ? m.length : 0; }
  function decodeBytes(bytes) {
    var u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var out = { text: "", encoding: "utf-8", confidence: "certain", warning: null, replaced: 0 };
    if (hasSig(u, [0xFF, 0xFE])) { out.text = new TextDecoder("utf-16le").decode(u); out.encoding = "utf-16le"; return out; }
    if (hasSig(u, [0xFE, 0xFF])) { out.text = new TextDecoder("utf-16be").decode(u); out.encoding = "utf-16be"; return out; }
    try { out.text = new TextDecoder("utf-8", { fatal: true }).decode(u); return out; } catch (e) { /* not valid UTF-8: fall through */ }
    var loose = new TextDecoder("utf-8").decode(u);
    var bad = countMatches(loose, /\uFFFD/g), good = countMatches(loose, /[^\x00-\x7F\uFFFD]/g);
    if (good >= 4 && bad <= Math.max(1, good * 0.02)) {
      out.text = loose; out.confidence = "damaged"; out.replaced = bad;
      out.warning = "This file is UTF-8 text, but " + bad + " byte" + (bad === 1 ? " is" : "s are") + " not valid UTF-8 and " + (bad === 1 ? "was" : "were") + " replaced with the \uFFFD mark. Everything else was read correctly.";
      return out;
    }
    var high = 0;
    for (var i = 0; i < u.length; i++) if (u[i] >= 0x80) high++;
    var ar = new TextDecoder("windows-1256").decode(u);
    var arLetters = countMatches(ar, /[\u0600-\u06FF]/g), neutral = countMatches(ar, /[\u200C-\u200F]/g);
    var denom = Math.max(1, high - neutral);
    if (arLetters >= 3 && arLetters / denom >= 0.8) {
      out.text = ar; out.encoding = "windows-1256"; out.confidence = "detected";
      out.warning = "This file is not UTF-8. It was read as Windows-1256 (Arabic) because most of its non-ASCII bytes are Arabic letters in that encoding. Check that the text looks right; if it does not, save the file as UTF-8 and open it again.";
      return out;
    }
    var w = new TextDecoder("windows-1252").decode(u);
    var undef = countMatches(w, /[\u0080-\u009F]/g);
    var accented = countMatches(w, /[\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]/g);
    if (!undef && high > 0 && high <= u.length * 0.2 && accented / high >= 0.6) {
      out.text = w; out.encoding = "windows-1252"; out.confidence = "assumed";
      out.warning = "This file is not UTF-8. Its accented letters were read as Windows-1252 (Latin-1). That is a guess, because single-byte encodings look alike. If any letter looks wrong, save the file as UTF-8 and open it again.";
      return out;
    }
    out.text = w; out.encoding = "windows-1252"; out.confidence = "uncertain";
    out.warning = "The text encoding of this file could not be identified. It is not UTF-8 and it does not look like Arabic (Windows-1256) or Western European (Windows-1252 / Latin-1) text. It was read as Windows-1252, so many characters are probably wrong. Save the file as UTF-8 and open it again for a reliable reading.";
    return out;
  }

  /* Recognised pages carry no line positions, so the strip that removes running heads and page numbers from
     a text-layer page cannot see them. On a scan the same furniture is still identifiable by where it sits and
     by coming back page after page with only the digits changing. The rules, in order:
       1. only the first two and the last two lines of a page are ever candidates;
       2. a candidate must be short - at most 60% of that page's median non-empty line length;
       3. a candidate at the very top or very bottom must sit next to a normal-length line, so a page whose
          opening line is short because the whole page is short (dialogue, a list) is not read as a header;
       4. the same shape, digits replaced by #, must come back in the same position on at least half the pages,
          and never on fewer than three.
     Anything that fails one of those is kept. A page's first body line is only ever at risk if it is short,
     sits above a normal-length line, and comes back at the top of half the pages - which is what a running
     head looks like.
     A head the recogniser fused to the page's first sentence is never dropped (MAX_FRAME_WORDS), because the
     sentence would go with it. Where that same head has already been established as furniture by standing
     alone at the top of at least half the pages, the head alone is cut off the front of the opening line and
     the rest of the line is kept as recognised:
       5. the cut needs the head's own evidence from other pages, happens only on a page whose own head was not
          already removed, lands on a word boundary, leaves at least three words, and is skipped when what is
          left would begin mid-sentence (a lowercase letter) - which a sentence fused behind a head never does.
          A recognised line is no longer than the body lines around it, so a fused one can be short; the test
          for a fused line is the established head at its front, not its length.
     Returns the dropped lines so the caller can count them, and pushes one line per cut into cutLog when the
     caller passes one. */
  function stripOcrFurniture(pageTexts, cutLog) {
    if (!pageTexts || pageTexts.length < 3) return [];
    var lines = pageTexts.map(function (t) { return String(t == null ? "" : t).split("\n"); });
    var median = lines.map(function (ls) {
      var v = ls.map(function (l) { return l.trim().length; }).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; });
      return v.length ? v[Math.floor(v.length / 2)] : 0;
    });
    /* Hard normalisation, then exact equality: digits to #, bidi marks removed, punctuation and separators to a
       single space, whitespace collapsed, case folded. It exists so that a footer recognised with one slash short
       still matches, and it is deliberately not a similarity test: on a document whose body text repeats, two body
       lines score 1.000 against each other, so any threshold loose enough to merge furniture would also merge body
       text. What protects the text is position, length and coverage; the shape test only decides whether two
       candidates are the same line. */
    var shape = function (s) {
      return String(s).trim().toLowerCase()
        /* Decompose first, then drop the combining marks, so a letter the recogniser returned with an accent
           folds to the same shape as the plain letter: RÂJAH and RAJAH have to be the same running head, and
           without this the accent became a word break and the two never matched. */
        .normalize("NFD")
        .replace(/\p{M}+/gu, "")
        .replace(/[\u200e\u200f\u061c\u202a-\u202e]/g, "")
        .replace(/\d+/g, "#")
        /* A letter is a letter in any script: a non-ASCII letter inside a word is part of the word, not a
           break. ASCII punctuation and separators still become a single space. */
        .replace(/[^\p{L}\p{N}_#]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
    };
    /* Never strip a line that carries body text. A running head the recogniser fused into the page's first
       sentence comes back as one line, and losing that sentence to catch the head would be the worst trade here.
       A frame line is a handful of words - a head, a date, a URL, a page number - while a fused line is a whole
       sentence, so a candidate longer than MAX_FRAME_WORDS words is treated as body and left alone, head and all. */
    var MAX_FRAME_WORDS = 8;
    var looksLikeBody = function (t) { return t.split(/\s+/).filter(Boolean).length > MAX_FRAME_WORDS; };
    var isShort = function (p, i) { var t = lines[p][i]; return !!t && t.trim().length > 0 && median[p] > 0 && t.trim().length <= median[p] * 0.6; };
    /* The page must carry normal text of its own, so a short line at its edge is read as furniture and not as the
       whole page being short. Testing the page rather than the line next to it matters on real pages: the last
       body line before a footer is often short, and requiring it to be long kept every footer. */
    var pageHasBody = function (p, i) {
      var t = lines[p][i] ? lines[p][i].trim().length : 0;
      for (var j = 0; j < lines[p].length; j++) { if (j === i) continue; var l = lines[p][j]; if (l && l.trim().length >= Math.max(2 * t, t + 20)) return true; }
      return false;
    };
    /* Positions are taken over the NON-EMPTY lines: a page's recognised text usually ends with a newline or a
       blank line, and counting raw indices would put the last two positions on blank lines and leave the footer
       at the bottom of the page untouched. */
    var positions = function (ls) {
      var idx = [];
      for (var i = 0; i < ls.length; i++) if (ls[i] && ls[i].trim()) idx.push(i);
      var out = [];
      [idx[0], idx[1], idx[idx.length - 2], idx[idx.length - 1]].forEach(function (i) { if (typeof i === "number" && out.indexOf(i) < 0) out.push(i); });
      return out;
    };
    /* A page's frame appears once per page. A body line that repeats, repeats inside the page as well, so a
       candidate that also occurs elsewhere on its own page is body text and is left alone. This is local and needs
       no threshold, and it is what stops a repeated last body line being read as a footer. */
    var appearsOnceOnPage = function (p, i, k) {
      for (var j = 0; j < lines[p].length; j++) {
        if (j === i) continue;
        var l = lines[p][j];
        if (l && l.trim() && shape(l) === k) return false;
      }
      return true;
    };
    var cands = lines.map(function (ls, p) {
      return positions(ls).map(function (i) {
        if (looksLikeBody((ls[i] || "").trim())) return null;
        if (!isShort(p, i)) return null;
        if (!pageHasBody(p, i)) return null;
        var k = shape(ls[i]);
        if (!appearsOnceOnPage(p, i, k)) return null;
        return { i: i, k: k };
      }).filter(Boolean);
    });
    var counts = {};
    cands.forEach(function (list) { list.forEach(function (c) { counts[c.k] = (counts[c.k] || 0) + 1; }); });
    var threshold = Math.max(3, Math.ceil(pageTexts.length / 2));
    /* A fused head is only ever cut on the strength of the same head standing alone at the top of other pages,
       so that evidence is counted by position: a line that only ever comes back at the foot of a page is a
       footer, and is never cut from the front of a page's opening line. */
    var topTwo = function (ls) {
      var idx = [];
      for (var i = 0; i < ls.length && idx.length < 2; i++) if (ls[i] && ls[i].trim()) idx.push(i);
      return idx;
    };
    var topCounts = {};
    cands.forEach(function (list, p) {
      var top = topTwo(lines[p]);
      list.forEach(function (c) { if (top.indexOf(c.i) >= 0) topCounts[c.k] = (topCounts[c.k] || 0) + 1; });
    });
    var dropped = [];
    cands.forEach(function (list, p) {
      list.forEach(function (c) {
        if (counts[c.k] < threshold) return;
        dropped.push(lines[p][c.i].trim());
        lines[p][c.i] = null;
      });
    });
    /* A head does not have to be short to be a head. On a page whose own lines are short the same head that is
       furniture on every other page can fail the length test and stay, and the sentence splitter then joins it
       to the first body line, so it is spoken as the start of that sentence. Where a page's opening line is
       exactly a head already established at the top of at least half the pages, it is removed as furniture.
       The test is equality with a known head, never shortness: a short genuine opening line that is not a
       known head is left alone. */
    lines.forEach(function (ls, p) {
      var top = topTwo(ls);
      if (!top.length) return;
      var i = top[0];
      for (var j = 0; j < i; j++) if (ls[j] === null) return;
      var raw = ls[i] == null ? "" : String(ls[i]).trim();
      if (!raw) return;
      var key = shape(raw);
      if (!key || (topCounts[key] || 0) < threshold) return;
      dropped.push(raw);
      ls[i] = null;
    });
    /* What is left after a cut must still read as the page's own sentence, and the only cheap evidence of that
       is a capital letter. A script with no case cannot show it: an Arabic line that merely begins with the
       head's words looks exactly like an Arabic head fused to a sentence, so cutting there would take the first
       words of body text on a guess. The cut therefore runs only where the rest of the line begins a sentence -
       an upper-case letter, or a digit, which cannot be a continuation of the head. */
    var startsSentence = function (s) {
      var c = String(s).charAt(0);
      if (!c) return false;
      if (/[0-9]/.test(c)) return true;
      return c.toLowerCase() !== c.toUpperCase() && c === c.toUpperCase();
    };
    var cuts = 0;
    var cutPages = {};
    var log = cutLog && typeof cutLog.push === "function" ? cutLog : null;
    lines.forEach(function (ls, p) {
      var top = topTwo(ls);
      if (!top.length) return;
      var i = top[0];
      /* Only a page whose own head is still there can be carrying a fused one. If a line above this one was
         already removed, that was this page's head and it came off cleanly, so the opening line is body and is
         left exactly as recognised. */
      for (var j = 0; j < i; j++) if (ls[j] === null) return;
      var raw = ls[i] == null ? "" : String(ls[i]).trim();
      if (!raw) return;
      var words = [], re = /\S+/g, m2;
      while ((m2 = re.exec(raw))) words.push(m2.index + m2[0].length);
      for (var k = words.length - 1; k >= 1; k--) {
        var head = raw.slice(0, words[k - 1]);
        var rest = raw.slice(words[k - 1]).trim();
        if (!rest || rest.split(/\s+/).length < 3 || !startsSentence(rest)) continue;
        var key = shape(head);
        if (!key || (topCounts[key] || 0) < threshold) continue;
        ls[i] = rest;
        cuts++;
        cutPages[p] = true;
        if (log) log.push(head + " -> kept: " + rest);
        break;
      }
    });
    if (dropped.length || cuts) {
      for (var q = 0; q < lines.length; q++) {
        if (lines[q].indexOf(null) < 0 && !cutPages[q]) continue;
        pageTexts[q] = lines[q].filter(function (l) { return l !== null; }).join("\n");
      }
    }
    return dropped;
  }


  return {
    detectLanguage: detectLanguage,
    detectLanguageConfidence: detectLanguageConfidence,
    wordStartAt: wordStartAt,
    splitColumns: splitColumns,
    splitOnScriptSwitch: splitOnScriptSwitch,
    fixVisualOrderRtl: fixVisualOrderRtl,
    fixLamAlefOrder: fixLamAlefOrder,
    continuesAcrossPages: continuesAcrossPages,
    stripRunningFurniture: stripRunningFurniture,
    stripOcrFurniture: stripOcrFurniture,
    furnitureKey: furnitureKey,
    isPageNumber: isPageNumber,
    foldMarks: foldMarks,
    lineFromItems: lineFromItems,
    normalizeWhitespace: normalizeWhitespace,
    normalizeExtractedText: normalizeExtractedText,
    dehyphenate: dehyphenate,
    splitIntoSentences: splitIntoSentences,
    chunkSentences: chunkSentences,
    chunkWithSentenceIndex: chunkWithSentenceIndex,
    sniffUnsupported: sniffUnsupported,
    decodeBytes: decodeBytes
  };
});
