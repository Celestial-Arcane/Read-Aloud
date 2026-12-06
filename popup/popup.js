/* ReadAloud popup: injects the reader into the active tab and relays controls. */
(function () {
  "use strict";

  var INJECT_FILES = ["/shared/store.js", "/shared/text.js", "/shared/tts-engine.js", "/shared/piper-bridge.js", "/content/read-page.js"];

  var statusEl = document.getElementById("status");
  var rateInput = document.getElementById("rate");
  var rateValue = document.getElementById("rate-value");

  function setStatus(text, isError) {
    statusEl.textContent = text || "";
    statusEl.className = isError ? "error" : "";
  }

  function currentRate() {
    return parseFloat(rateInput.value);
  }

  rateInput.addEventListener("input", function () {
    rateValue.textContent = currentRate().toFixed(1) + "×";
    sendToTab({ type: "SET_RATE", rate: currentRate() });
    RAStore.saveSettings({ rate: currentRate() });
  });

  var langSel = document.getElementById("lang");
  var langState = document.getElementById("lang-state");
  // The saved language mode (Auto or a manual language) stays until the user changes it.
  var manualLang = null;
  function showLangState(extra) {
    var label = langSel.options[langSel.selectedIndex] ? langSel.options[langSel.selectedIndex].textContent : "";
    langState.textContent = langSel.value === "auto" ? "Language: Auto (detected from the text each time)" : "Language: " + label + " (manual)";
    if (extra) langState.textContent += ". " + extra;
  }
  langSel.addEventListener("change", function () {
    var o = { lang: langSel.value };
    if (langSel.value !== "auto") { manualLang = langSel.value; o.manualLang = langSel.value; }
    RAStore.saveSettings(o);
    showLangState();
  });
  showLangState();

  RAStore.loadSettings(function (s) {
    if (s.lang && langSel.querySelector('option[value="' + s.lang + '"]')) langSel.value = s.lang;
    manualLang = s.manualLang;
    showLangState();
    if (s.rate !== null) {
      rateInput.value = String(s.rate);
      rateValue.textContent = s.rate.toFixed(1) + "×";
    }
  });

  /* Voice list: the same saved voice setting the reader writes (settings.voiceURI). Native voices come from this
   * browser; the Piper voices are the ones page reading can use today (English US). A Piper voice runs on this
   * device; if it is not downloaded yet, the row under the list offers the download (user's click only). */
  var voiceSel = document.getElementById("voice");
  var voiceState = document.getElementById("voice-state");
  var PIPER_POPUP = ["en_US-lessac-high", "en_US-ryan-high", "en_US-ljspeech-high"].map(function (id) {
    var p = window.PIPER_PINS[id];
    return { voiceURI: "piper:" + id, piperId: id, name: p.name, lang: p.lang, sizeMB: p.sizeMB };
  });
  var savedVoice = null;
  function nativeVoices() {
    try { return (window.speechSynthesis && speechSynthesis.getVoices && speechSynthesis.getVoices()) || []; } catch (e) { return []; }
  }
  function fillVoices() {
    var lang = langSel.value === "auto" ? (manualLang || null) : langSel.value;
    var all = nativeVoices();
    var match = function (v) { return !lang || (window.RATTS && RATTS.voiceMatches ? RATTS.voiceMatches(v, lang) : true); };
    var list = all.filter(match);
    voiceSel.innerHTML = "";
    var auto = document.createElement("option"); auto.value = ""; auto.textContent = "Automatic"; voiceSel.appendChild(auto);
    var seen = {};
    if (!lang || lang === "en-US") PIPER_POPUP.forEach(function (v) {
      var o = document.createElement("option"); o.value = v.voiceURI; o.textContent = v.name + " (" + v.lang + ", local)"; voiceSel.appendChild(o); seen[v.voiceURI] = 1;
    });
    list.forEach(function (v) {
      if (!v.voiceURI || seen[v.voiceURI]) return; seen[v.voiceURI] = 1;
      var o = document.createElement("option"); o.value = v.voiceURI;
      o.textContent = v.name + " (" + v.lang + ", " + (v.localService === false ? "online" : "local") + ")"; voiceSel.appendChild(o);
    });
    var missing = false;
    if (savedVoice && seen[savedVoice]) voiceSel.value = savedVoice;
    else if (savedVoice) { missing = true; voiceSel.value = ""; }
    var none = !list.length && !(!lang || lang === "en-US");
    voiceState.textContent = (none ? "No browser voices for this language. Add one in your system speech settings." : "") + (missing ? (none ? " " : "") + "Your saved voice is not in this list for this language, so Automatic is shown." : "");
  }
  voiceSel.addEventListener("change", function () {
    savedVoice = voiceSel.value || null;
    RAStore.saveSettings({ voiceURI: savedVoice });
    voiceState.textContent = "";
  });

  VoiceDropdown.attach(voiceSel, {});
  try { if (window.speechSynthesis) speechSynthesis.addEventListener("voiceschanged", fillVoices); } catch (e) { /* no speech API */ }
  langSel.addEventListener("change", fillVoices);
  RAStore.loadSettings(function (s) { savedVoice = s.voiceURI || null; fillVoices(); });
  fillVoices();

  /* Clear saved data asks for a second click within 5 seconds before deleting anything. */
  var clearBtn = document.getElementById("clear-data");
  var clearArmed = null;
  var clearOrigHTML = clearBtn.innerHTML;
  function disarmClear() {
    if (clearArmed) { clearTimeout(clearArmed); clearArmed = null; }
    clearBtn.innerHTML = clearOrigHTML;
  }
  clearBtn.addEventListener("click", function () {
    if (!clearArmed) {
      clearBtn.textContent = "Click again to clear saved data";
      clearArmed = setTimeout(disarmClear, 5000);
      setStatus("Click again within 5 seconds to confirm.");
      return;
    }
    disarmClear();
    RAStore.clearAll(function () {
      setStatus("Saved settings and reading positions cleared.");
    });
  });

  /* Dark mode: a per-tab invert filter on the page being read. Session-only: the state lives in
   * chrome.storage.session keyed by tab id, so it never survives the browser session, and the
   * filter itself is dropped by the browser when the tab navigates or closes. Uses the same
   * activeTab + scripting permissions as Read this page; no new permission. */
  var DARK_CSS = "html { background: #fff !important; filter: invert(1) hue-rotate(180deg) !important; } " +
    "img, video, canvas { filter: invert(1) hue-rotate(180deg) !important; }";
  var darkBtn = document.getElementById("dark-mode");
  function darkKey(tabId) { return "darkmode:" + tabId; }
  var darkLabel = document.getElementById("dark-mode-label");
  function showDark(on) {
    darkLabel.textContent = on ? "Dark mode: On" : "Dark mode: Off";
    darkBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  darkBtn.addEventListener("click", function () {
    withActiveTab(function (tab) {
      var key = darkKey(tab.id);
      chrome.storage.session.get(key).then(function (o) {
        var on = !(o && o[key]);
        var call = on
          ? chrome.scripting.insertCSS({ target: { tabId: tab.id }, css: DARK_CSS })
          : chrome.scripting.removeCSS({ target: { tabId: tab.id }, css: DARK_CSS });
        return call.then(function () {
          var s = {};
          s[key] = on;
          return chrome.storage.session.set(s).then(function () {
            showDark(on);
            setStatus(on ? "This tab is darkened until it reloads or closes." : "Dark mode off for this tab.");
          });
        });
      }).catch(function () {
        setStatus("This page cannot be darkened (a browser page or a built-in viewer).", true);
      });
    });
  });
  chrome.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
    if (!tabs || !tabs.length) return;
    var key = darkKey(tabs[0].id);
    return chrome.storage.session.get(key).then(function (o) { showDark(!!(o && o[key])); });
  }).catch(function () { /* state unknown; button keeps its Off label */ });

  function withActiveTab(fn) {
    chrome.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
      if (!tabs || !tabs.length) {
        setStatus("No active tab found.", true);
        return;
      }
      fn(tabs[0]);
    }).catch(function (e) {
      setStatus("Error: " + e.message, true);
    });
  }

  // Installs a function-injected message dispatcher that delegates to the
  // reader's handler. Firefox does not deliver runtime messages to listeners
  // registered by file-injected scripts (root cause unknown; reproduced on
  // ESR 153.8 and Developer 162.0b1), while function-injected listeners do
  // receive them. The dispatcher is idempotent: repeat clicks never stack
  // listeners. The reader's own listener defers to it (see read-page.js), so
  // Chromium/Brave handle each message exactly once.
  function installDispatcher(tabId) {
    return chrome.scripting.executeScript({
      target: { tabId: tabId },
      func: function () {
        if (window.__readAloudDispatcher) return;
        window.__readAloudDispatcher = true;
        chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
          if (typeof window.__readAloudMessage === "function") {
            window.__readAloudMessage(msg).then(function (r) { sendResponse(r); }, function () { sendResponse(undefined); });
            return true;
          }
          return undefined;
        });
      }
    }).catch(function () { /* restricted page; files path still reports errors */ });
  }

  function injectReader(tabId) {
    return installDispatcher(tabId).then(function () {
      return chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: INJECT_FILES
      });
    });
  }

  /* Pause / Resume / Stop only act on a reader that is running: idle = all three disabled,
   * speaking = Pause + Stop, paused = Resume + Stop. */
  function showTransport(state) {
    var speaking = state === "speaking", paused = state === "paused";
    document.getElementById("pause").disabled = !speaking;
    document.getElementById("resume").disabled = !paused;
    document.getElementById("stop").disabled = !(speaking || paused);
  }
  showTransport("idle");
  function sendToTab(msg) {
    withActiveTab(function (tab) {
      chrome.tabs.sendMessage(tab.id, msg).then(function (st) {
        showTransport(msg.type === "STOP" ? "idle" : (st && st.state) || "idle");
      }).catch(function () { showTransport("idle"); /* no reader active */ });
    });
  }

  // B4: reflect live playback state when the popup is (re)opened.
  withActiveTab(function (tab) {
    chrome.tabs.sendMessage(tab.id, { type: "STATE" }).then(function (st) {
      if (st) showTransport(st.state);
      if (st && st.total && st.state !== "idle") {
        setStatus("Reading sentence " + (st.index + 1) + " of " + st.total + " — " + st.state + ".");
      }
    }).catch(function () { /* no reader on this tab */ });
  });

  function readAloud(type) {
    withActiveTab(function (tab) {
      if (!/^https?:|^file:/.test(tab.url || "")) {
        setStatus("This tab cannot be read (browser-internal page). Open the PDF/text reader instead.", true);
        return;
      }
      if (/^file:/.test(tab.url || "")) {
        if (/Firefox\//.test(navigator.userAgent || "")) {
          setStatus("This page can't read local files in Firefox. Open the file in the PDF / text reader above instead.", true);
        } else {
          setStatus("Local files need 'Allow access to file URLs' in the extension details — or use the PDF / text reader above.", true);
        }
        return;
      }
      injectReader(tab.id).then(function () {
        return chrome.tabs.sendMessage(tab.id, { type: type, rate: currentRate(), lang: langSel.value, prefLang: manualLang || undefined });
      }).then(function (resp) {
        if (!resp) {
          setStatus("No response from the page. Try reloading the tab.", true);
        } else if (resp.ok) {
          showTransport("speaking");
          setStatus("Reading " + resp.sentences + " sentences" + (resp.langLabel ? " in " + resp.langLabel + (resp.detected ? " (detected)" : "") : "") + "." +
            (resp.uncertain ? " The language could not be detected with confidence, so " + resp.langLabel + (resp.fromPref ? " (your last choice)" : " (the default)") + " was used. Pick a language above to change it." : ""));
        } else if (resp.lang && resp.lang !== "en-US" && (resp.reason === "no-lang-voice" || resp.reason === "no-local-voice")) {
          setStatus(resp.onlineCount > 0
            ? "Only online voices are available for " + resp.langLabel + ", and none is chosen yet, so nothing was read. Open the PDF/text reader and choose a voice there first."
            : "No voice for " + resp.langLabel + (resp.detected ? " (detected from the text)" : "") + " is available, so nothing was read and no other voice was used. Installed voice languages: " + (resp.installed || "none") + ". Add a voice in your system speech settings or choose another language here.", true);
        } else if (resp.reason === "no-local-voice" || resp.reason === "no-lang-voice") {
          setStatus(resp.onlineCount > 0
            ? "Only online English (United States) voices are available, and none is chosen yet, so the page was not read. Open the PDF/text reader and choose a voice there first."
            : "No English (United States) voice is available, so the page was not read. Open the PDF/text reader, choose a voice there, or add an English voice in your system speech settings.", true);
        } else if (resp.reason === "voice-unavailable") {
          setStatus((resp.piper ? "Your chosen voice is a Piper voice, which web pages can't use yet." : "Your chosen voice isn't available right now.") + " Nothing was read and no other voice was used. You can choose another voice in the reader.", true);
        } else if (resp.reason === "no-selection") {
          setStatus("Select some text on the page first.", true);
        } else if (resp.reason === "no-text") {
          setStatus("No readable text found on this page.", true);
        } else {
          setStatus("Could not start reading on this page.", true);
        }
      }).catch(function (e) {
        setStatus("Cannot access this page: " + e.message, true);
      });
    });
  }

  document.getElementById("read-page").addEventListener("click", function () { readAloud("READ_PAGE"); });
  document.getElementById("read-selection").addEventListener("click", function () { readAloud("READ_SELECTION"); });
  document.getElementById("pause").addEventListener("click", function () { sendToTab({ type: "PAUSE" }); });
  document.getElementById("resume").addEventListener("click", function () { sendToTab({ type: "RESUME" }); });
  document.getElementById("stop").addEventListener("click", function () { sendToTab({ type: "STOP" }); setStatus("Stopped."); });

  document.getElementById("open-reader").addEventListener("click", function () {
    chrome.tabs.create({ url: chrome.runtime.getURL("reader/reader.html") });
    window.close();
  });
})();
