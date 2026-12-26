/*
 * ReadAloud TTS engine: a sentence queue on top of window.speechSynthesis.
 * Works in content scripts and extension pages in Firefox and Chromium.
 * Exposes a single global: RATTS.createEngine(options).
 */
(function (root) {
  "use strict";

  // Split a sentence that is longer than max characters into parts of at most max. mode "space" cuts at the last space
  // before max (the previous behaviour, kept for comparison); mode "clause" prefers the last strong boundary (; : and the
  // Arabic semicolon, or a spaced dash) and then the last comma (, or the Arabic comma) that leaves a part of at least 40%
  // of max, and only then falls back to the last space. A boundary needs whitespace after it, so numbers such as 1,234 or
  // 3:30 are never cut. No characters are dropped: the parts are the text trimmed at the cut points.
  function splitLongSentence(sentence, max, mode) {
    var parts = [];
    var rest = String(sentence || "");
    var minLen = Math.floor(max * 0.4);
    while (rest.length > max) {
      var cut = -1;
      if (mode === "clause") {
        var strong = -1, weak = -1;
        for (var i = minLen - 1; i < max && i < rest.length - 1; i++) {
          var ch = rest.charAt(i), next = rest.charAt(i + 1);
          if (!/\s/.test(next)) continue;
          if (ch === ";" || ch === ":" || ch === "\u061B") strong = i + 1;
          else if (ch === "," || ch === "\u060C") weak = i + 1;
          else if ((ch === "\u2014" || ch === "\u2013") && /\s/.test(rest.charAt(i - 1))) strong = i + 1;
        }
        cut = strong > 0 ? strong : weak;
      }
      if (cut <= 0) {
        cut = rest.lastIndexOf(" ", max);
        if (cut <= 0) {
          cut = max;
          var hi = rest.charCodeAt(cut - 1); // never split a surrogate pair (emoji, rare Arabic/CJK symbols)
          if (hi >= 0xD800 && hi <= 0xDBFF) cut -= 1;
        }
      }
      parts.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) parts.push(rest);
    return parts;
  }

  function createEngine(opts) {
    var options = opts || {};
    var synth = root.speechSynthesis;
    var UtterCtor = null;        // set by useSynth (page-side Piper proxy); null = the browser's own
    var sentences = [];
    var index = 0;               // index of the sentence being spoken / next to speak
    var utterSeq = 0;
    var state = "idle";          // idle | speaking | paused
    var sentenceMap = [];        // queue index -> original sentence index
    var currentUtter = null;     // retained so Chrome cannot GC a live utterance
    var watchdog = null;         // interval handle for the stall watchdog
    var lastSpeakAt = 0;
    var startSeen = false;
    var stallRetries = 0;
    var listeners = {};

    function emit(event, payload) {
      (listeners[event] || []).forEach(function (fn) {
        try { fn(payload); } catch (e) { /* listener errors must not kill the engine */ }
      });
    }

    function on(event, fn) {
      listeners[event] = listeners[event] || [];
      listeners[event].push(fn);
    }

    function supported() {
      return typeof synth !== "undefined" && (!!UtterCtor || typeof root.SpeechSynthesisUtterance !== "undefined");
    }

    function getState() {
      return {
        state: state,
        index: index,
        total: sentences.length,
        sentenceIndex: sentenceMap.length ? sentenceMap[Math.min(index, sentenceMap.length - 1)] : index,
        currentText: sentences[index] || ""
      };
    }

    function speakCurrent() {
      var mySeq = ++utterSeq;
      if (index >= sentences.length) {
        disarmWatchdog(); // natural completion: no live utterance to watch (B16)
        state = "idle";
        emit("end", getState());
        emit("state", getState());
        return;
      }
      var utter = new (UtterCtor || root.SpeechSynthesisUtterance)(sentences[index]);
      if (options.voice) utter.voice = options.voice;
      if (typeof options.rate === "number") utter.rate = options.rate;
      if (typeof options.pitch === "number") utter.pitch = options.pitch;
      if (options.lang) utter.lang = options.lang;
      utter.onend = function () {
        if (state !== "speaking") return; // stopped or superseded
        index++;
        if (index < sentences.length) emit("progress", getState());
        speakCurrent();
      };
      utter.onerror = function (e) {
        // A Piper voice failure carries the cause the user can act on. Report it before the stale-utterance
        // guard: the shim falls back to another voice itself, which supersedes this utterance, and the cause
        // would otherwise be dropped while only the fallback's own error reached the UI.
        if (e && e.error === "piper-failed") emit("voiceError", { error: "piper-failed", message: (e && e.message) || null, stale: mySeq !== utterSeq });
        if (e && (e.error === "interrupted" || e.error === "canceled")) return;
        // A real failure (e.g. no voices on this system): reset to idle so
        // the UI does not get stuck pretending to play.
        stopInternal();
        emit("error", { error: (e && e.error) || "unknown", message: (e && e.message) || null, state: getState() });
        emit("state", getState());
      };
      currentUtter = utter; // retain: Chrome can GC unreferenced live utterances
      lastSpeakAt = Date.now();
      startSeen = false;
      utter.onstart = function () { startSeen = true; };
      synth.speak(utter);
      if (typeof synth.prefetchAhead === 'function') { var ahead = [], depth = synth.lookahead || 1; for (var q = 1; q <= depth && index + q < sentences.length; q++) if (sentences[index + q]) ahead.push(sentences[index + q]); if (ahead.length) { try { synth.prefetchAhead(ahead, utter.voice); } catch (e) {} } } /* candidate look-ahead window (Piper) */
      else if (typeof synth.prefetch === 'function' && sentences[index + 1]) { try { synth.prefetch(sentences[index + 1], utter.voice); } catch (e) {} } /* optional look-ahead hook (Piper) */
      armWatchdog();
      emit("state", getState());
    }

    /*
     * Chromium can silently drop a queued utterance (never starts) or stop a
     * long one without firing onend. The watchdog restarts an utterance that
     * never started (bounded retries) and nudges resume() while speaking,
     * which is a no-op elsewhere and works around the Chrome long-utterance
     * cutoff. Skipped when the synth does not expose speaking/pending.
     */
    function armWatchdog() {
      if (watchdog || typeof synth.speaking !== "boolean") return;
      var interval = typeof options.watchdogMs === "number" ? options.watchdogMs : 10000;
      watchdog = setInterval(function () {
        if (state !== "speaking") return;
        if (!startSeen && !synth.speaking && !synth.pending && Date.now() - lastSpeakAt > (options.stallGraceMs || 3000)) {
          if (stallRetries < 2) {
            stallRetries++;
            speakCurrent(); // re-queue the dropped utterance
          } else {
            stopInternal();
            emit("error", { error: "speech-stalled", state: getState() });
            emit("state", getState());
          }
        } else if (startSeen && synth.speaking && !synth.paused) {
          synth.resume(); // Chrome long-utterance keep-alive; no-op elsewhere
        }
      }, interval);
      if (watchdog.unref) watchdog.unref();
    }

    function disarmWatchdog() {
      if (watchdog) { clearInterval(watchdog); watchdog = null; }
    }

    // Long utterances are silently truncated by several platform voices
    // (notably network voices), so overlong sentences are hard-split at load.
    // sentenceMap keeps each queue entry's original sentence for highlighting.
    var MAX_UTTERANCE = 260;
    function splitLong(sentence) { return splitLongSentence(sentence, MAX_UTTERANCE, "clause"); }

    function load(newSentences, startIndex) {
      try { if (synth && typeof synth.release === "function") synth.release(); } catch (e) {}
      stopInternal();
      var raw = (newSentences || []).slice();
      sentences = [];
      sentenceMap = [];
      raw.forEach(function (s, i) {
        splitLong(s).forEach(function (part) {
          sentences.push(part);
          sentenceMap.push(i);
        });
      });
      // startIndex counts sentences, the queue counts parts: a sentence longer than the cap becomes
      // several parts, so a sentence index has to be translated to the first part of that sentence.
      // Without parts the two spaces are identical and this picks the same entry as before.
      var start = Math.min(Math.max(startIndex || 0, 0), Math.max(raw.length - 1, 0));
      for (var q = 0; q < sentenceMap.length; q++) { if (sentenceMap[q] === start) { start = q; break; } }
      index = Math.min(start, Math.max(sentences.length - 1, 0));
      emit("state", getState());
    }

    /* Add sentences to the end of the queue without touching what is playing. Used when a scanned
       document's text arrives page by page: the reader grows while the reader reads, with no restart. */
    function append(newSentences) {
      var raw = (newSentences || []).slice();
      if (!raw.length) return sentences.length;
      var base = sentenceMap.length ? Math.max.apply(null, sentenceMap) + 1 : sentences.length;
      raw.forEach(function (s, i) {
        splitLong(s).forEach(function (part) {
          sentences.push(part);
          sentenceMap.push(base + i);
        });
      });
      emit("state", getState());
      return sentences.length;
    }

    function play(fromIndex) {
      if (!supported()) {
        emit("error", { error: "tts-unsupported", state: getState() });
        return false;
      }
      if (typeof fromIndex === "number") index = Math.min(Math.max(fromIndex, 0), Math.max(sentences.length - 1, 0));
      if (!sentences.length) return false;
      if (index >= sentences.length) index = 0; // replay after natural completion restarts from the top
      synth.cancel(); // clear any stuck queue before starting
      state = "speaking";
      speakCurrent();
      return true;
    }

    function pause() {
      if (state === "speaking") {
        synth.pause();
        state = "paused";
        emit("state", getState());
      }
    }

    function resume() {
      if (state === "paused") {
        synth.resume();
        state = "speaking";
        emit("state", getState());
      }
    }

    function stopInternal(keepFrom) {
      disarmWatchdog();
      if (supported()) { if (typeof keepFrom === "number" && typeof synth.prefetchAhead === "function") { var kw = [], depth = synth.lookahead || 1; for (var q = 0; q <= depth && keepFrom + q < sentences.length; q++) if (sentences[keepFrom + q]) kw.push(sentences[keepFrom + q]); synth.cancel({ keep: kw }); } else synth.cancel(); }
      currentUtter = null;
      state = "idle";
    }

    function stop() {
      stopInternal();
      index = 0;
      emit("state", getState());
    }

    function next() {
      if (index < sentences.length - 1) {
        var wasSpeaking = state === "speaking" || state === "paused";
        stopInternal(wasSpeaking ? index + 1 : undefined);
        index++;
        if (wasSpeaking) { state = "speaking"; speakCurrent(); }
        else emit("state", getState());
      }
    }

    function prev() {
      if (index > 0) {
        var wasSpeaking = state === "speaking" || state === "paused";
        stopInternal(wasSpeaking ? index - 1 : undefined);
        index--;
        if (wasSpeaking) { state = "speaking"; speakCurrent(); }
        else emit("state", getState());
      }
    }

    function sameVoice(a, b) {
      if (a === b) return true;
      if (!a || !b) return false;
      return (a.voiceURI || a.name) === (b.voiceURI || b.name) && String(a.lang || "") === String(b.lang || "");
    }

    function setRate(rate) {
      if ((typeof options.rate === "number" ? options.rate : 1) === rate) return; // unchanged: never restart the sentence being read
      options.rate = rate;
      // Piper: change the playback speed of the sentence being read, no restart. Other synths (native) and paused playback keep the existing behaviour.
      if (state === "speaking" && typeof synth.setLiveRate === "function") { var live = false; try { live = synth.setLiveRate(rate) === true; } catch (err) {} if (live) { if (currentUtter) currentUtter.rate = rate; return; } }
      // Rate only applies to new utterances; restart the current one if playing.
      if (state === "speaking") {
        stopInternal();
        state = "speaking";
        speakCurrent();
      }
    }

    function setPitch(pitch) {
      if ((typeof options.pitch === "number" ? options.pitch : 1) === pitch) return;
      options.pitch = pitch;
      if (state === "speaking") {
        stopInternal();
        state = "speaking";
        speakCurrent();
      }
    }

    function setLang(lang) {
      options.lang = lang || null;
    }

    function setVoice(voice) {
      // The page re-reads the voice list on every voices-changed event and
      // while it loads; re-applying the same voice must not restart (repeat)
      // the sentence that is being read.
      if (sameVoice(options.voice || null, voice || null)) { if (voice) options.voice = voice; return; }
      options.voice = voice;
      if (state === "speaking") {
        stopInternal();
        state = "speaking";
        speakCurrent();
      }
    }

    return {
      on: on,
      supported: supported,
      load: load,
      append: append,
      play: play,
      pause: pause,
      resume: resume,
      stop: stop,
      next: next,
      prev: prev,
      setRate: setRate,
      setPitch: setPitch,
      setVoice: setVoice,
      useSynth: function (s, U) { var n = s || root.speechSynthesis; if (n === synth) return true; try { synth.cancel(); } catch (e) {} synth = n; UtterCtor = s ? U : null; return true; },
      setLang: setLang,
      getState: getState
    };
  }

  // Voice privacy gate: without an explicit online-voice opt-in, only voices
  // the browser marks as local may be used and the ambiguous "browser
  // default" is never chosen silently. Returns the voice to use (null means
  // browser default, only returned when opted in) and whether playback must
  // pause for a deliberate online-voice choice.
  // True when a voice speaks the given language ("en" matches en, en-US, en_GB).
  function voiceMatches(v, lang) {
    var want = String(lang).toLowerCase();
    var l = String(v.lang || "").toLowerCase().replace("_", "-");
    if (v.altLangs && v.altLangs.some(function (a) { return String(a).toLowerCase() === want; })) return true;
    return l === want || l.indexOf(want + "-") === 0;
  }

  // The user chooses the language (English United States by default); the
  // program never picks a language from the document and never falls back to
  // a voice of another language. Online voices are listed with local ones.
  // Default pick inside the chosen language: the first local voice, else the
  // first online one. A voice the user chose is kept; if it is missing from
  // the list (for example an online voice while offline) it is NOT replaced
  // silently: savedMissing is true and the caller must say so.
  function chooseVoice(voices, savedURI, lang) {
    lang = lang || "en-US";
    var all = voices;
    var eligible = voices.filter(function (v) { return voiceMatches(v, lang); });
    var locals = eligible.filter(function (v) { return v.localService !== false && !v.optIn; }); // optIn voices (Piper) are never picked automatically
    var onlines = eligible.filter(function (v) { return v.localService === false; });
    var r = { voice: null, needsChoice: false, savedMissing: false, localCount: locals.length,
              onlineCount: onlines.length, noLangVoice: all.length > 0 && eligible.length === 0 };
    if (savedURI) {
      for (var i = 0; i < eligible.length; i++) {
        if (eligible[i].voiceURI === savedURI) { r.voice = eligible[i]; return r; }
      }
      var known = all.some(function (v) { return v.voiceURI === savedURI; });
      if (!known && all.length > 0) { r.savedMissing = true; return r; }
    }
    // An online voice is never picked for the user: with no saved choice and
    // no local voice, the user has to choose one deliberately.
    r.voice = locals[0] || null;
    if (!r.voice && onlines.length) r.needsChoice = true;
    return r;
  }

  // Browser-aware first-use recommendation. It never changes the active voice and never starts a
  // download. A voice the user saved is respected; in Edge the verified local voice that
  // chooseVoice picks is used as is; elsewhere an opt-in (Piper) voice for the chosen language is
  // offered as a recommendation the user must accept, and must then download explicitly.
  function recommendVoice(voices, savedURI, lang, isEdge) {
    if (savedURI) return { voice: null, reason: "saved-choice" };
    if (isEdge) return { voice: null, reason: "edge-uses-local" };
    var cand = (voices || []).filter(function (v) { return v.optIn && !v.noRecommend && voiceMatches(v, lang || "en-US"); });
    if (!cand.length) return { voice: null, reason: "none-for-language" };
    // accentMapped: the voice is for another regional variant of the language (for example a British
    // English voice offered for English (United States)). The UI must say so.
    var want = String(lang || "en-US").toLowerCase();
    var accented = function (v) { var vl = String(v.lang || "").toLowerCase().replace("_", "-"); return !(vl === want || vl.indexOf(want + "-") === 0); };
    // A voice for the chosen region wins over an accent-mapped stand-in (owner decision Dec 1: the US
    // voice is offered for English (United States)); the stand-in stays as the fallback offer.
    var opt = cand.filter(function (v) { return !accented(v); })[0] || cand[0];
    return { voice: opt, reason: "optin-recommended", accentMapped: accented(opt) };
  }

  root.RATTS = { createEngine: createEngine, chooseVoice: chooseVoice, voiceMatches: voiceMatches, recommendVoice: recommendVoice, splitLongSentence: splitLongSentence };
})(typeof self !== "undefined" ? self : this);
