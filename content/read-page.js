/*
 * ReadAloud content script. Injected on demand by the popup via
 * chrome.scripting.executeScript. Extracts the selection or the main
 * article text of the current page, reads it aloud, and shows a small
 * floating control bar so playback can be controlled after the popup closes.
 */
(function () {
  "use strict";

  if (window.__readAloudInjected) return; // idempotent injection
  window.__readAloudInjected = true;

  var engine = null;
  var controlBar = null;
  var barShadow = null; // shadow root of the in-page bar: style isolation from the host page
  var readBlocks = []; // leaf blocks of the last container extraction
  var sentenceEls = []; // sentence index -> source block element
  var highlightedEl = null;

  function getSelectionText() { return withRubyHidden(getSelectionTextRaw); }
  function getSelectionTextRaw() {
    var sel = window.getSelection();
    return sel ? String(sel.toString()) : "";
  }

  /*
   * Extract the main readable text of the page: the selection if there is
   * one, else the best-scoring content container. Containers are scored
   * Readability-style: block text length, penalized by link density,
   * weighted by semantic class/id hints. Boilerplate (nav, sidebars,
   * share/related/comment blocks) is excluded from the collected text.
   */
  var SKIP_TAGS = /^(NAV|ASIDE|FOOTER|HEADER|FORM|BUTTON|SCRIPT|STYLE|NOSCRIPT|IFRAME|SELECT|CANVAS|OBJECT|EMBED|VIDEO|AUDIO)$/;
  var SKIP_CLASS = /(share|sharing|social|related|comment|promo|advert|newsletter|subscribe|cookie|breadcrumb|pagination|toolbar|widget|sidebar|menu|nav|popup|modal|banner)/i;
  var GOOD_CLASS = /(article|content|post|entry|main|story|article-body|post-body|body-text|text)/i;
  var BAD_CLASS = /(nav|sidebar|comment|footer|header|promo|related|share|widget|menu|banner|ad)/i;
  var BLOCK_TAGS = /^(P|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE)$/;

  // Whole class tokens only: "comment-list" is boilerplate, "commentary" or "shareholder-letter" are not.
  var SKIP_TOKEN = /^(comments?|share|sharing|social|related|promo|sidebar|widget|advert|advertisement|newsletter|subscribe|cookie|breadcrumbs?|pagination|toolbar|popup|modal|banner|menu|nav|navbar|navigation)([-_](list|section|bar|buttons?|links?|posts?|articles?|stories|box|block|container|wrapper|area|form|items?|banner|notice))?$/;
  function isBoilerplateClass(cls) {
    var toks = String(cls).toLowerCase().split(/\s+/);
    for (var k = 0; k < toks.length; k++) if (toks[k] && SKIP_TOKEN.test(toks[k])) return true;
    return false;
  }

  // A <header> that sits inside an <article>/<main> is the article's own heading block (title, byline), not the
  // site header; it is read. Its <nav>, buttons and boilerplate-class children are still skipped by their own rules.
  function isSkipTag(n) {
    if (!SKIP_TAGS.test(n.tagName)) return false;
    if (n.tagName === "HEADER" && n.parentElement && n.parentElement.closest && n.parentElement.closest("article, main, [role=main]")) return false;
    return true;
  }
  var noClassSkip = false; // set while re-reading a container whose real content sits inside a boilerplate-named class
  function insideSkipped(el) {
    for (var n = el; n && n !== document.body; n = n.parentElement) {
      if (isSkipTag(n)) return true;
      var cls = (n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className) || "";
      if (!noClassSkip && typeof cls === "string" && isBoilerplateClass(cls)) return true;
    }
    return false;
  }

  // Body of a closed <details> (everything except its first <summary>) is not shown, so it is not read.
  function insideClosedDetails(el) {
    for (var n = el; n && n.parentElement; n = n.parentElement) {
      var p = n.parentElement;
      if (p.tagName === "DETAILS" && !p.open) {
        var first = null;
        for (var c = p.firstElementChild; c; c = c.nextElementSibling) { if (c.tagName === "SUMMARY") { first = c; break; } }
        if (n !== first) return true;
      }
    }
    return false;
  }

  function isVisible(el) {
    var style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && !insideClosedDetails(el);
  }

  // Leaf-most text blocks of a container, boilerplate excluded.
  function collectBlocks(root) {
    var blocks = [];
    var all = root.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre");
    Array.prototype.forEach.call(all, function (el) {
      if (el.querySelector("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre")) return; // keep leaf-most only
      if (insideSkipped(el) || !isVisible(el)) return;
      var text = (el.innerText || "").trim();
      if (text) blocks.push(text);
    });
    return blocks;
  }

  // Reading blocks of a container in source order: leaf text elements (p, headings, li...) as before, plus
  // the text that sits directly inside div/section/td-like elements, as one block per uninterrupted run.
  // A run is a pseudo-block ({innerText, contains, classList}) because it is not a single element.
  var LEAF_TAGS = /^(P|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE)$/;
  var CONTAINER_TAGS = /^(DIV|SECTION|ARTICLE|MAIN|UL|OL|DL|DD|DT|TABLE|TBODY|THEAD|TFOOT|TR|TD|TH|FIGURE|FIGCAPTION|ADDRESS|DETAILS|SUMMARY|CENTER|BODY)$/;
  var LEAF_SEL = "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre";
  var BLOCKISH_SEL = LEAF_SEL + ", div, section, article, main, ul, ol, dl, dd, dt, table, tr, td, th, figure, figcaption, address, details, summary, center";

  function makeRun(nodes) {
    var text = nodes.map(function (n) { return n.nodeType === 3 ? n.data : (n.innerText || n.textContent || ""); }).join("").replace(/\s+/g, " ").trim();
    if (!text) return null;
    return {
      isRun: true, nodes: nodes, innerText: text,
      contains: function (x) { return nodes.some(function (n) { return n === x || n.contains(x); }); },
      classList: { add: function () {}, remove: function () {} }
    };
  }

  function collectBlockObjs(root) {
    var out = [];
    function blockish(el) { return LEAF_TAGS.test(el.tagName) || CONTAINER_TAGS.test(el.tagName) || !!el.querySelector(BLOCKISH_SEL); }
    function walk(el) {
      if (insideSkipped(el) || !isVisible(el)) return;
      if (LEAF_TAGS.test(el.tagName) && !el.querySelector(LEAF_SEL)) {
        if ((el.innerText || "").trim()) out.push(el);
        return;
      }
      var run = [];
      function flush() { if (run.length) { var r = makeRun(run); if (r) out.push(r); run = []; } }
      Array.prototype.forEach.call(el.childNodes, function (c) {
        if (c.nodeType === 3) { if (!(el.tagName === "DETAILS" && !el.open)) run.push(c); return; } // text directly inside a closed details is its hidden body
        if (c.nodeType !== 1) return;
        if (insideSkipped(c) || !isVisible(c)) return;
        if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|CANVAS|OBJECT|EMBED|VIDEO|AUDIO|BR|WBR)$/.test(c.tagName)) { if (c.tagName === "BR") run.push(document.createTextNode(" ")); return; }
        if (blockish(c)) { flush(); walk(c); } else run.push(c);
      });
      flush();
    }
    walk(root);
    return out;
  }

  function scoreContainer(el) {
    var blocks = collectBlocks(el);
    var len = blocks.join("\n").length;
    if (len < 200) return -1;
    var fullLen = (el.innerText || " ").length || 1;
    var linkLen = 0;
    Array.prototype.forEach.call(el.querySelectorAll("a"), function (a) {
      linkLen += (a.innerText || "").length;
    });
    var score = len * (1 - Math.min(linkLen / fullLen, 0.9));
    var cls = ((el.className || "") + " " + (el.id || ""));
    if (typeof cls === "string") {
      if (GOOD_CLASS.test(cls)) score *= 1.5;
      if (BAD_CLASS.test(cls)) score *= 0.3;
    }
    if (el.tagName === "ARTICLE" || el.tagName === "MAIN") score *= 1.25;
    return score;
  }

  // Blocks of a container. Guard: if skipping by class removed 60% or more of the text that tag-based skipping
  // keeps and nothing kept sits in an article/main element, the content itself carries a boilerplate-looking class, so use the unfiltered-by-class blocks
  // (script/style/nav/hidden text are still skipped).
  function blocksWithGuard(root) {
    var len = function (arr) { return arr.reduce(function (n, b) { return n + (b.innerText || "").replace(/\s+/g, " ").trim().length; }, 0); };
    var objs = collectBlockObjs(root), kept = len(objs);
    noClassSkip = true;
    var all; try { all = collectBlockObjs(root); } finally { noClassSkip = false; }
    // Content kept inside a real <article>/<main> is trusted: comment threads next to it stay skipped.
    var semantic = objs.some(function (b) { return b.closest && b.closest("article, main, [role=main]"); });
    return (!semantic && len(all) > 0 && kept < len(all) * 0.4) ? all : objs;
  }

  // Text inside open shadow roots (web components). Only used when the normal page walk finds almost nothing.
  function topHost(el) { for (var n = el; ; ) { var r = n.getRootNode && n.getRootNode(); if (r && r.host) n = r.host; else return n; } }
  // Document (composed) order: light blocks and shadow blocks sorted by where their element / outermost host sits.
  function anchorOf(b) { return b.anchor || (b.isRun ? b.nodes[0] : b); }
  function inDocumentOrder(blocks) {
    var tagged = blocks.map(function (b, i) { return { b: b, i: i, a: anchorOf(b) }; });
    tagged.sort(function (x, y) {
      if (x.a !== y.a && x.a && y.a && x.a.compareDocumentPosition) {
        var c = x.a.compareDocumentPosition(y.a);
        if (c & 4) return -1;      // y follows x
        if (c & 2) return 1;       // y precedes x
      }
      return x.i - y.i;
    });
    return tagged.map(function (t) { return t.b; });
  }
  function shadowBlockObjs() {
    var out = [];
    // Visible and not boilerplate all the way up, crossing shadow boundaries (host classes and tags count too).
    function usable(node) {
      for (var n = node; n; n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null) {
        if (n === document.body || n === document.documentElement) return true;
        if (isSkipTag(n) || !isVisible(n)) return false;
        var cls = (n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className) || "";
        if (typeof cls === "string" && isBoilerplateClass(cls)) return false;
      }
      return true;
    }
    function visit(root) {
      Array.prototype.forEach.call(root.querySelectorAll("*"), function (el) {
        if (!el.shadowRoot) return;
        var sr = el.shadowRoot;
        if (usable(el)) {
          Array.prototype.forEach.call(sr.querySelectorAll(LEAF_SEL), function (b) {
            if (b.querySelector(LEAF_SEL) || !usable(b)) return;
            var t = (b.innerText || b.textContent || "").trim();
            if (t) out.push({ anchor: topHost(el), isRun: true, nodes: [b], innerText: t.replace(/\s+/g, " "), contains: function (x) { return b === x || b.contains(x); }, classList: { add: function () {}, remove: function () {} } });
          });
        }
        visit(sr);
      });
    }
    if (document.body) visit(document.body);
    return out;
  }

  // Ruby glosses (rt/rp) are hidden while the text is read, so "漢(かん)字(じ)" becomes "漢字". The style is removed in the same tick, before any paint.
  function withRubyHidden(fn) {
    var hide = document.createElement("style");
    hide.textContent = "rt,rp{display:none !important}";
    (document.head || document.documentElement).appendChild(hide);
    try { return fn(); } finally { if (hide.parentNode) hide.parentNode.removeChild(hide); }
  }

  function extractPageText(ignoreSelection) { return withRubyHidden(function () { return extractPageTextRaw(ignoreSelection); }); }

  function extractPageTextRaw(ignoreSelection) {
    var selected = ignoreSelection ? "" : getSelectionText();
    if (selected && selected.trim().length > 2) { readBlocks = []; return selected; }

    var best = null;
    var bestScore = 0;
    Array.prototype.forEach.call(
      document.querySelectorAll("article, main, [role=main], div, section"),
      function (el) {
        var score = scoreContainer(el);
        if (score > bestScore) { bestScore = score; best = el; }
      }
    );
    if (best) {
      var objs = blocksWithGuard(best);
      readBlocks = objs;
      return window.RAText.normalizeExtractedText(objs.map(function (b) { return (b.innerText || "").trim(); }).join("\n\n"));
    }
    if (document.body) {
      var bobjs = blocksWithGuard(document.body);
      var btext = window.RAText.normalizeExtractedText(bobjs.map(function (b) { return (b.innerText || "").trim(); }).join("\n\n"));
      if (btext && btext.length >= 200) { readBlocks = bobjs; return btext; }
      var sb0 = shadowBlockObjs();
      if (sb0.length) { var comb = inDocumentOrder(bobjs.concat(sb0)); readBlocks = comb; return window.RAText.normalizeExtractedText(comb.map(function (b) { return (b.innerText || "").trim(); }).join("\n\n")); }
      if (btext) { readBlocks = bobjs; return btext; }
    }
    var sb = shadowBlockObjs();
    if (sb.length) {
      readBlocks = sb;
      return window.RAText.normalizeExtractedText(sb.map(function (b) { return b.innerText; }).join("\n\n"));
    }
    readBlocks = [];
    var text = document.body ? document.body.innerText || "" : ""; // innerText only: textContent would include hidden text
    return window.RAText.normalizeExtractedText(text);
  }


  /*
   * Bar styles live inside the bar's own shadow root: page CSS cannot reach
   * in, and bar styles cannot leak out. Token values mirror shared/tokens.css
   * (keep in sync); light by default, dark under prefers-color-scheme.
   */
  var BAR_CSS = `
:host {
  color-scheme: light dark;
  --font-sans: system-ui, sans-serif;
  --bg-surface: #FFFFFF; --bg-surface-subtle: #ECF0F0; --bg-surface-hover: #E3E9E9;
  --text-primary: #131A1B; --text-secondary: #4B585B;
  --border-subtle: #DCE3E3; --focus-ring: #8C6D1F;
  --radius-pill: 9999px; --dur-fast: 120ms; --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --shadow-float: 0 2px 10px rgba(15, 25, 25, 0.18);
}
@media (prefers-color-scheme: dark) {
  :host {
    --bg-surface: #171D1F; --bg-surface-subtle: #1D2426; --bg-surface-hover: #252E31;
    --text-primary: #EDF2F2; --text-secondary: #A6B4B6;
    --border-subtle: #263033; --focus-ring: #F2CC74;
    --shadow-float: 0 2px 10px rgba(0, 0, 0, 0.6);
  }
}
@media (prefers-reduced-motion: reduce) { :host { --dur-fast: 0ms; } }
.bar { display:flex; gap:6px; align-items:center; flex-wrap:wrap; justify-content:center; box-sizing:border-box;
  background:var(--bg-surface); color:var(--text-primary); border-bottom:1px solid var(--border-subtle);
  padding:6px max(10px, env(safe-area-inset-right)) 6px max(10px, env(safe-area-inset-left));
  font:13px/1.4 var(--font-sans); box-shadow:var(--shadow-float); }
.bar button { background:var(--bg-surface-subtle); border:none; color:var(--text-primary); border-radius:var(--radius-pill);
  padding:4px 10px; cursor:pointer; display:inline-flex; align-items:center; font:inherit;
  transition:background-color var(--dur-fast) var(--ease-standard); }
.bar button:hover { background:var(--bg-surface-hover); }
.bar button:focus-visible, .bar select:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
.bar .progress { min-width:56px; text-align:center; }
.bar select { background:var(--bg-surface-subtle); color:var(--text-primary); border:none; border-radius:var(--radius-pill);
  padding:4px 6px; font:12px var(--font-sans); max-width:120px; cursor:pointer; }
.bar .collapse svg { transition:transform var(--dur-fast) var(--ease-standard); }
.bar.collapsed .collapse svg { transform:rotate(180deg); }
.bar.collapsed .lang { display:none; }
`;

  function ensureControlBar() {
    if (controlBar) return controlBar;
    controlBar = document.createElement("div");
    controlBar.id = "readaloud-control-bar";
    controlBar.setAttribute("role", "toolbar");
    controlBar.setAttribute("aria-label", "ReadAloud playback controls");
    // Host carries positioning only (inline, so page CSS can hardly move it).
    // Everything visual lives in the shadow root (BAR_CSS), token-themed.
    controlBar.style.cssText = [
      // Pinned top toolbar (his steering, matching the reader's collapsed toolbar):
      // edge-to-edge at the very top of the page, no floating pill.
      "position:fixed", "top:0", "left:0", "right:0", "z-index:2147483647", "display:block"
    ].join(";");
    barShadow = controlBar.attachShadow({ mode: "open" });
    var barStyle = document.createElement("style");
    barStyle.textContent = BAR_CSS;
    barShadow.appendChild(barStyle);
    var bar = document.createElement("div");
    bar.className = "bar";
    barShadow.appendChild(bar);

    // Inline SVG icons: reliable in every environment, unlike Unicode glyphs.
    var ICONS = {
      play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20"/></svg>',
      pause: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
      stop: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>',
      prev: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="3" height="14" rx="1"/><polygon points="19 5 9.5 12 19 19"/></svg>',
      next: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 5 14.5 12 5 19"/><rect x="16" y="5" width="3" height="14" rx="1"/></svg>',
      chevron: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 15 12 9 18 15"/></svg>'
    };

    function btn(icon, title, onClick) {
      var b = document.createElement("button");
      b.innerHTML = ICONS[icon];
      b.title = title;
      b.setAttribute("aria-label", title);
      b.addEventListener("click", onClick);
      bar.appendChild(b);
      return b;
    }

    btn("prev", "Previous sentence", function () { engine && engine.prev(); });
    var pauseBtn = btn("pause", "Pause / resume", function () {
      if (!engine) return;
      var s = engine.getState().state;
      if (s === "speaking") engine.pause();
      else if (s === "paused") engine.resume();
    });
    btn("next", "Next sentence", function () { engine && engine.next(); });
    btn("stop", "Stop", function () {
      if (engine) engine.stop();
      removeControlBar();
    });
    var label = document.createElement("span");
    label.id = "readaloud-progress";
    label.className = "progress";
    label.setAttribute("aria-live", "polite");
    bar.appendChild(label);

    // Visible language choice for page reading: English, Arabic or French. Changing it
    // switches to a voice for that language and continues from the current sentence;
    // with no voice for it, nothing changes and a notice says so.
    var langSel = document.createElement("select");
    langSel.id = "readaloud-lang";
    langSel.className = "lang";
    langSel.title = "Reading language";
    langSel.setAttribute("aria-label", "Reading language");
    [["en-US", "English"], ["ar-MA", "العربية"], ["fr-FR", "Français"]].forEach(function (o) {
      var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; langSel.appendChild(op);
    });
    langSel.value = currentLang;
    langSel.addEventListener("change", function () { changeLang(langSel.value, langSel); });
    bar.appendChild(langSel);

    // Visible voice choice for page reading (G1): the Piper voices this page's
    // language can use plus the installed system voices for it. The pick is
    // saved (shared with the reader and the popup) and applies live; a voice
    // that cannot play here is refused with a notice, never silently replaced.
    voiceSel = document.createElement("select");
    voiceSel.id = "readaloud-voice";
    voiceSel.className = "lang"; // same styling and collapsed-bar behavior as the language select
    voiceSel.title = "Reading voice";
    voiceSel.setAttribute("aria-label", "Reading voice");
    voiceSel.addEventListener("change", function () { changeVoice(voiceSel.value); });
    bar.appendChild(voiceSel);
    if (window.RAStore && RAStore.loadSettings) RAStore.loadSettings(function (st) { barSettings = st || {}; rebuildVoiceSel(); });
    if (window.speechSynthesis && speechSynthesis.addEventListener) speechSynthesis.addEventListener("voiceschanged", rebuildVoiceSel);
    rebuildVoiceSel();

    // Collapse: same contract as the reader player — collapsed shows ONLY the
    // transport (play/pause, previous, next, stop) plus this expand arrow.
    // View-local, not saved.
    var barCollapsed = false;
    var collapseBtn = btn("chevron", "Collapse the control bar", function () { setBarCollapsed(!barCollapsed); });
    collapseBtn.classList.add("collapse");
    collapseBtn.setAttribute("aria-expanded", "true");
    function setBarCollapsed(on) {
      barCollapsed = on;
      // Collapsed keeps the progress text ("3 / 12") — the contract is transport + text.
      bar.classList.toggle("collapsed", on);
      collapseBtn.title = on ? "Expand the control bar" : "Collapse the control bar";
      collapseBtn.setAttribute("aria-label", collapseBtn.title);
      collapseBtn.setAttribute("aria-expanded", String(!on));
    }

    controlBar.update = function (st) {
      label.textContent = st.total ? (st.index + 1) + " / " + st.total : "";
      pauseBtn.innerHTML = st.state === "paused" ? ICONS.play : ICONS.pause;
    };
    document.documentElement.appendChild(controlBar);
    // Room at the very end of the page so the bar never sits on top of the last lines.
    if (padBefore === null) {
      padBefore = document.documentElement.style.paddingTop;
      document.documentElement.style.paddingTop = (controlBar.getBoundingClientRect().height + 12) + "px";
    }
    return controlBar;
  }

  var currentLang = "en-US";
  var padBefore = null;

  function changeLang(lang, sel) {
    if (!engine || !LANG_LABELS[lang]) return;
    var voices = (window.speechSynthesis && speechSynthesis.getVoices ? speechSynthesis.getVoices() : []) || [];
    var choice = window.RATTS.chooseVoice(voices, null, lang);
    var usedOnline = false;
    // The user deliberately picked this language on the bar: when only online
    // voices exist for it, use the first one of that exact language (never a
    // voice of another language). Online voices send spoken text to the
    // browser's or system's voice provider.
    if (!choice.voice && choice.needsChoice) {
      var online = voices.filter(function (v) { return v.localService === false && window.RATTS.voiceMatches(v, lang); })[0];
      if (online) { choice = { voice: online }; usedOnline = true; }
    }
    // Refuse whenever no voice fits, including when the browser reports no voices at all.
    if (!choice.voice) {
      sel.value = currentLang;
      toast("No voice for " + LANG_LABELS[lang] + " is installed, so the reading language was not changed.");
      return;
    }
    // A language pick that will proceed returns to a system voice; only now drop Piper, so a refused change (above) leaves the Piper read untouched. A Piper voice is re-picked from the voice selector.
    if (piperActive) { piperActive = false; piperWdClear(); if (engine.useSynth) engine.useSynth(null); }
    // The notice comes first: setVoice may restart the current sentence at once.
    if (usedOnline) toast("Reading in " + LANG_LABELS[lang] + " with an online voice: spoken text is sent to your browser's or system's voice provider.");
    currentLang = lang;
    engine.setLang(lang);
    if (choice.voice) engine.setVoice(choice.voice);
    currentVoiceURI = choice.voice ? choice.voice.voiceURI : "";
    rebuildVoiceSel();
  }

  function removeControlBar() {
    if (padBefore !== null) { document.documentElement.style.paddingTop = padBefore; padBefore = null; }
    if (controlBar && controlBar.parentNode) controlBar.parentNode.removeChild(controlBar);
    controlBar = null;
    barShadow = null;
    voiceSel = null;
  }

  /*
   * Follow-along highlight: the block element (paragraph, heading, list
   * item) containing the currently spoken sentence is outlined on the page.
   * Block-level, never text-node surgery, so arbitrary page DOMs stay safe.
   */
  function ensureHighlightStyle() {
    if (document.getElementById("readaloud-highlight-style")) return;
    var st = document.createElement("style");
    st.id = "readaloud-highlight-style";
    st.textContent = ".readaloud-current-block{background:rgba(255,224,130,.45) !important;" +
      "outline:2px solid #d4a017 !important;border-radius:3px !important;}";
    (document.head || document.documentElement).appendChild(st);
  }

  function clearHighlight() {
    if (highlightedEl) highlightedEl.classList.remove("readaloud-current-block");
    highlightedEl = null;
  }

  // Map each sentence to the first block (in reading order) containing it.
  function mapSentencesToBlocks(sentences) { withRubyHidden(function () { mapSentencesToBlocksRaw(sentences); }); }
  function mapSentencesToBlocksRaw(sentences) {
    sentenceEls = [];
    if (!readBlocks.length) return;
    var norm = function (t) { return String(t).replace(/\s+/g, " ").trim(); };
    var bi = 0;
    for (var i = 0; i < sentences.length; i++) {
      var probe = norm(sentences[i]).slice(0, 30);
      var found = -1;
      for (var j = bi; j < readBlocks.length && probe; j++) {
        if (norm(readBlocks[j].innerText).indexOf(probe) !== -1) { found = j; break; }
      }
      if (found !== -1) { sentenceEls[i] = readBlocks[found]; bi = found; }
    }
  }

  function updateHighlight(st) {
    var idx = typeof st.sentenceIndex === "number" ? st.sentenceIndex : st.index;
    if (st.state === "idle" || idx == null) { clearHighlight(); return; }
    var el = sentenceEls[idx];
    if (!el || el === highlightedEl) return;
    clearHighlight();
    ensureHighlightStyle();
    el.classList.add("readaloud-current-block");
    highlightedEl = el;
  }

  var lastPosSave = 0;

  var LANG_LABELS = { "en-US": "English (United States)", "ar-MA": "Arabic (Morocco)", "fr-FR": "French (France)" };
  var DETECTED = { en: "en-US", ar: "ar-MA", fr: "fr-FR" };
  // Language for this reading: the popup's explicit choice, or detected from
  // the text when the popup says "auto". No message language means English
  // (United States), as before. Detection happens only when reading starts.
  // Auto with an uncertain detection (very short text, Old English letters that
  // look like French accents, mixed evidence) does not guess a language from
  // the text: it uses the user's last manual language when there is one, else
  // English, and says so (uncertain: true). A manual choice is never overridden
  // and runs no detection.
  function resolveLang(text, requested, pref) {
    if (requested === "auto") {
      var d = window.RAText.detectLanguageConfidence(text, 0.5);
      if (d.confident) return { lang: DETECTED[d.lang] || "en-US", detected: true };
      var p = LANG_LABELS[pref] ? pref : "en-US";
      return { lang: p, detected: false, uncertain: true, fromPref: p === pref };
    }
    return { lang: LANG_LABELS[requested] ? requested : "en-US", detected: false, manual: LANG_LABELS[requested] ? true : false };
  }

  // ---- Piper through the extension's offscreen host (prototype) ----
  var PIPER_WEB = {
    "piper:en_US-lessac-high": { name: "Piper Lessac", lang: "en-US", voiceURI: "piper:en_US-lessac-high", piperId: "en_US-lessac-high", localService: true },
    "piper:en_US-ryan-high": { name: "Piper Ryan", lang: "en-US", voiceURI: "piper:en_US-ryan-high", piperId: "en_US-ryan-high", localService: true },
    "piper:en_US-ljspeech-high": { name: "Piper LJSpeech", lang: "en-US", voiceURI: "piper:en_US-ljspeech-high", piperId: "en_US-ljspeech-high", localService: true }
  };
  function PUtter(text) { this.text = text; this.voice = null; this.lang = ""; this.rate = 1; this.pitch = 1; this.volume = 1; }
  var proxy = null;
  var piperActive = false, piperWd = null, currentVoiceURI = "", lastErrToast = 0, barSettings = null, voiceSel = null;
  // Piper-path start watchdog (page side): the proxy facade exposes no speaking/pending, so the engine's own watchdog never arms for it. 60s without progress while Piper owns the read means a silent stall: stop and say so.
  function piperWdClear() { if (piperWd) { clearTimeout(piperWd); piperWd = null; } }
  function piperWdArm() {
    if (!piperActive) return;
    piperWdClear();
    piperWd = setTimeout(function () {
      piperWd = null;
      try { if (engine) engine.stop(); } catch (e) {}
      toast("Piper did not start reading. Try again, or choose another voice.");
    }, 60000);
  }
  function piperProxy() {
    if (proxy) return proxy;
    if (!window.RAPiperBridge || typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage || !chrome.runtime.onMessage) return null;
    var bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
    var sid = Array.prototype.map.call(bytes, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    proxy = window.RAPiperBridge.createProxy({ onHostLost: function () { piperWdClear(); toast("Piper reading stopped unexpectedly. Right-click the text and choose Read from here to start again."); }, onClosed: function () { piperWdClear(); toast("Reading stopped: another tab started reading."); try { if (engine) engine.stop(); } catch (e) {} removeControlBar(); clearHighlight(); }, newSid: function () { return sid; }, send: function (m) { try { var p = chrome.runtime.sendMessage(m); if (p && p.catch) p.catch(function () {}); } catch (e) {} } });
    chrome.runtime.onMessage.addListener(function (msg, sender, reply) { if (!sender || sender.id !== chrome.runtime.id || sender.tab || !msg) return; if (msg.ra === "piper-ev") { if (msg.ev === "working") { piperWdArm(); return; } proxy.deliver(msg); } else if (msg.ra === "piper-ping" && msg.sid === sid) { try { reply({ ok: true, sid: sid }); } catch (e) {} } });
    window.addEventListener("pagehide", function () { try { proxy.close(); } catch (e) {} });
    return proxy;
  }

  function rebuildVoiceSel() {
    if (!voiceSel) return;
    var voices = (window.speechSynthesis && speechSynthesis.getVoices ? speechSynthesis.getVoices() : []) || [];
    var onlineOK = !!(barSettings && barSettings.onlineOptIn); // online voices are listed only after the reader's online opt-in
    voiceSel.textContent = "";
    if (currentLang === "en-US") Object.keys(PIPER_WEB).forEach(function (uri) { var op = document.createElement("option"); op.value = uri; op.textContent = PIPER_WEB[uri].name + " (local AI)"; voiceSel.appendChild(op); });
    voices.forEach(function (v) {
      if (v.localService === false && !onlineOK) return;
      if (!window.RATTS || !RATTS.voiceMatches || !RATTS.voiceMatches(v, currentLang)) return;
      var op = document.createElement("option"); op.value = v.voiceURI; op.textContent = v.name; voiceSel.appendChild(op);
    });
    // Keep the active pick visible (and selected) even when the browser has not listed it yet.
    if (currentVoiceURI) {
      var found = false;
      for (var i = 0; i < voiceSel.options.length; i++) if (voiceSel.options[i].value === currentVoiceURI) { found = true; break; }
      if (!found) { var op0 = document.createElement("option"); op0.value = currentVoiceURI; op0.textContent = PIPER_WEB[currentVoiceURI] ? PIPER_WEB[currentVoiceURI].name + " (local AI)" : currentVoiceURI; voiceSel.appendChild(op0); }
      voiceSel.value = currentVoiceURI;
    }
  }

  function changeVoice(uri) {
    if (!engine || !uri || uri === currentVoiceURI) return;
    if (PIPER_WEB[uri]) {
      if (currentLang !== "en-US" || !piperProxy()) { rebuildVoiceSel(); toast("Piper voices read English (US) pages only."); return; }
      var att = readAttempt; // Stop or a newer read ends this voice change: a late probe answer must not toast or switch voice
      var settled = false, done = function (ok) {
        if (settled) return; settled = true;
        if (att !== readAttempt) return;
        if (!ok) { rebuildVoiceSel(); toast("The Piper voice couldn't be reached on this page. Try again, or choose another voice."); return; }
        piperActive = true;
        piperProxy().reactivate();
        engine.useSynth(piperProxy(), PUtter);
        engine.setLang(currentLang);
        engine.setVoice(PIPER_WEB[uri]);
        currentVoiceURI = uri;
        if (window.RAStore && RAStore.saveSettings) RAStore.saveSettings({ voiceURI: uri });
        rebuildVoiceSel();
      };
      try { var pr = chrome.runtime.sendMessage({ ra: "piper-probe" }); if (pr && pr.then) pr.then(function (r) { done(!!(r && r.ok)); }, function () { done(false); }); else done(false); } catch (e) { done(false); }
      setTimeout(function () { done(false); }, 1500);
      return;
    }
    var voices = (speechSynthesis.getVoices ? speechSynthesis.getVoices() : []) || [], v = null;
    for (var i = 0; i < voices.length; i++) if (voices[i].voiceURI === uri) { v = voices[i]; break; }
    if (!v) { rebuildVoiceSel(); toast("That voice isn't available right now. The list was refreshed."); return; }
    piperActive = false; piperWdClear();
    if (engine.useSynth) engine.useSynth(null);
    engine.setLang(currentLang);
    engine.setVoice(v);
    currentVoiceURI = uri;
    if (window.RAStore && RAStore.saveSettings) RAStore.saveSettings({ voiceURI: uri });
    rebuildVoiceSel();
  }

  // Attempt counter: every READ_* starts a new attempt and STOP ends whichever
  // attempt is pending. Async voice/probe callbacks capture the attempt and
  // no-op when it is stale, so a late refusal toast or begin() from an older
  // attempt cannot fire after Stop or into a newer attempt.
  var readAttempt = 0;
  function startReading(text, rate, cb, requestedLang, fromPoint, prefLang) {
    var attempt = ++readAttempt;
    var attemptAlive = function () { return attempt === readAttempt; };
    var pick = resolveLang(text, requestedLang, prefLang);
    currentLang = pick.lang;
    var existingSel = barShadow && barShadow.getElementById("readaloud-lang"); if (existingSel) existingSel.value = currentLang;
    var sentences = window.RAText.splitIntoSentences(text);
    if (!sentences.length) { cb({ ok: false, reason: "no-text" }); return; }
    if (!engine) {
      engine = window.RATTS.createEngine({ rate: rate || 1 });
      engine.on("state", function (st) {
        var bar = ensureControlBar();
        bar.update(st);
        updateHighlight(st);
        if (st.state === "speaking") piperWdArm(); else piperWdClear(); // never fires while paused or idle
        if (st.state === "idle") { piperActive = false; removeControlBar(); clearHighlight(); if (proxy) proxy.close(); } // piperActive=false: a late host "working" event after Stop must not re-arm the start watchdog
      });
      engine.on("progress", function (st) {
        piperWdArm();
        if (controlBar) controlBar.update(st);
        updateHighlight(st);
        if (window.RAStore && st.state !== "idle") {
          var now = Date.now();
          if (now - lastPosSave > 1500) {
            lastPosSave = now;
            var idx = typeof st.sentenceIndex === "number" ? st.sentenceIndex : st.index;
            var key = RAStore.pageKey(location.href);
            if (key) RAStore.savePosition(key, idx);
          }
        }
      });
      engine.on("end", function () { piperWdClear(); removeControlBar(); clearHighlight(); });
      engine.on("error", function (e) {
        piperWdClear();
        var code = (e && e.error) || "unknown", now = Date.now();
        if (now - lastErrToast < 10000) return; // one message per burst, never a stack of toasts
        lastErrToast = now;
        if (code === "piper-not-stored") toast("Open the Read Aloud page, choose the voice, press Download now, then read from here again.");
        else toast("Reading stopped (" + code + "). Try again, or choose another voice.");
      });
    }
    mapSentencesToBlocks(sentences);
    engine.load(sentences, 0);
    if (typeof rate === "number") engine.setRate(rate);

    function begin() {
      function playAt(i) {
        var ok = engine.play(i);
        if (ok) ensureControlBar().update(engine.getState());
        cb({ ok: ok, sentences: sentences.length, lang: pick.lang, langLabel: LANG_LABELS[pick.lang], detected: pick.detected, uncertain: !!pick.uncertain, fromPref: !!pick.fromPref });
      }
      // Resume where this page was last read (origin+path key, no query).
      // Look the position up BEFORE playing so a resumed read never blips
      // the first sentence before jumping.
      if (window.RAStore && !fromPoint) {
        var pageKey = RAStore.pageKey(location.href);
        if (pageKey) {
          RAStore.loadPosition(pageKey, function (savedIdx) {
            if (!attemptAlive()) return; // Stop (or a newer read) arrived while the saved position loaded
            var start = (savedIdx && savedIdx > 0 && savedIdx < sentences.length) ? savedIdx : 0;
            playAt(start);
          });
          return;
        }
      }
      playAt(0);
    }

    // Voice choice for page reading: a voice the user picked in the reader is
    // used as is (any language, local or online). Otherwise English (United
    // States) only, never a voice of another language. If the picked voice is
    // missing from the list (for example an online voice while offline) it is
    // not replaced silently. Online voices send spoken text to the provider.
    if (window.RAStore && window.RATTS.chooseVoice && window.speechSynthesis) {
      RAStore.loadSettings(function (s) {
        var firstList = (speechSynthesis.getVoices ? speechSynthesis.getVoices() : []) || [];
        if (!firstList.length && speechSynthesis.addEventListener) {
          // An empty list here usually means the browser is still loading its voices: wait for one voiceschanged (max ~1s) before the guards below decide anything.
          var listed = false, listedGo = function () { if (listed) return; listed = true; withVoices(s); };
          var onVoices = function () { try { speechSynthesis.removeEventListener("voiceschanged", onVoices); } catch (e) {} listedGo(); };
          speechSynthesis.addEventListener("voiceschanged", onVoices);
          setTimeout(listedGo, 1000);
          return;
        }
        withVoices(s);
      });
      function withVoices(s) {
        if (!attemptAlive()) return;
        var voices = (speechSynthesis.getVoices ? speechSynthesis.getVoices() : []) || [];
        // Saved Piper voice: spoken by the extension's own offscreen engine through the local bridge (no fallback voice).
        if (s.voiceURI && PIPER_WEB[s.voiceURI] && pick.lang === "en-US" && piperProxy()) {
          // Ask the background whether this browser has a Piper host (Chromium offscreen document, Firefox event-page iframe). Without one the old path runs unchanged.
          var settled = false, go = function (hasHost) {
            if (settled) return; settled = true;
            if (!attemptAlive()) return;
            if (hasHost) { piperActive = true; piperProxy().reactivate(); engine.useSynth(piperProxy(), PUtter); engine.setLang(pick.lang); engine.setVoice(PIPER_WEB[s.voiceURI]); currentVoiceURI = s.voiceURI; begin(); }
            else continueNative(s, voices, true);
          };
          // A cold background can answer after the 1.5s guard: retry the probe once (about 2s in) before falling back to native.
          var probe = function (left) {
            var answered = false, noans = function () { if (answered || settled) return; answered = true; if (left > 0) setTimeout(function () { probe(left - 1); }, 500); else go(false); };
            try { var pr = chrome.runtime.sendMessage({ ra: "piper-probe" }); if (pr && pr.then) pr.then(function (r) { if (answered || settled) return; answered = true; go(!!(r && r.ok)); }, noans); else noans(); } catch (e) { noans(); }
            setTimeout(noans, 1500);
          };
          probe(1);
          return;
        }
        if (s.voiceURI && PIPER_WEB[s.voiceURI] && pick.lang !== "en-US") toast("Piper voices read English (US) pages only; reading with a system voice.");
        continueNative(s, voices);
      }
    } else {
      begin();
    }
    function continueNative(s, voices, piperProbeFailed) {
        piperActive = false; piperWdClear();
        var picked = null;
        if (engine.useSynth) engine.useSynth(null);
        // Probe-failure fallback (only from the Piper startup probe): try an available system voice once.
        if (piperProbeFailed) {
          var fbChoice = RATTS.chooseVoice(voices, null, pick.lang);
          if (fbChoice.voice) {
            toast("Piper couldn't start. Using your system voice instead.");
            engine.setLang(pick.lang);
            engine.setVoice(fbChoice.voice);
            currentVoiceURI = fbChoice.voice.voiceURI;
            begin();
          } else {
            cb({ ok: false, reason: "voice-unavailable", onlineCount: 0, piper: true });
          }
          return;
        }
        if (s.voiceURI) {
          for (var i = 0; i < voices.length; i++) if (voices[i].voiceURI === s.voiceURI) picked = voices[i];
          // A chosen voice that is missing is not replaced silently (English reading keeps this rule).
          if (!picked && voices.length && pick.lang === "en-US") {
            cb({ ok: false, reason: "voice-unavailable", onlineCount: 0, piper: /^piper:/.test(String(s.voiceURI)) });
            return;
          }
          // A saved voice of another language is not used for this language.
          if (picked && !RATTS.voiceMatches(picked, pick.lang)) picked = null;
        }
        var choice = picked ? { voice: picked } : RATTS.chooseVoice(voices, null, pick.lang);
        if (!choice.voice && voices.length) {
          var have = {}; voices.forEach(function (v) { have[v.lang] = 1; });
          cb({ ok: false, reason: choice.noLangVoice ? "no-lang-voice" : "no-local-voice", onlineCount: choice.onlineCount || 0,
               lang: pick.lang, langLabel: LANG_LABELS[pick.lang], detected: pick.detected, installed: Object.keys(have).sort().join(", ") });
          return;
        }
        engine.setLang(pick.lang);
        if (choice.voice) engine.setVoice(choice.voice);
        currentVoiceURI = choice.voice ? choice.voice.voiceURI : "";
        begin();
    }
  }


  // "Read from here": the text from the right-clicked word to the end of the
  // page text. The click point comes from content/right-click-point.js.
  // Shown when the chosen voice is not in this browser's voice list. The Piper wording is used only when the saved voice id is a Piper id; otherwise the message is generic. No other voice is used.
  function voiceUnavailableMsg(r) {
    if (r && r.piper) return "The Piper voice couldn't be reached on this page. Nothing was read and no other voice was used. Try again, or choose another voice in the reader.";
    return "Your chosen voice isn't available right now. Nothing was read and no other voice was used. You can choose another voice in the reader.";
  }
  function toast(msg) {
    var t = document.createElement("div");
    t.setAttribute("role", "status");
    t.textContent = msg;
    t.style.cssText = "position:fixed;bottom:72px;right:8px;z-index:2147483647;background:#1f2430;color:#fff;box-sizing:border-box;" +
      "border-radius:8px;padding:8px 12px;font:13px/1.4 system-ui,sans-serif;max-width:min(320px,calc(100vw - 16px));box-shadow:0 2px 10px rgba(0,0,0,.35)";
    document.documentElement.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 6000);
  }

  function rangeTextNoRuby(r) {
    var frag = r.cloneContents(), gl = frag.querySelectorAll ? frag.querySelectorAll("rt,rp") : [];
    for (var i = 0; i < gl.length; i++) if (gl[i].parentNode) gl[i].parentNode.removeChild(gl[i]);
    return frag.textContent || "";
  }

  function textFromPoint() { return withRubyHidden(textFromPointRaw); }
  function textFromPointRaw() {
    var rc = window.__readAloudRC && window.__readAloudRC.get();
    if (!rc || !rc.node || !rc.node.isConnected) return { error: "no-point" };
    extractPageText(true); // sets readBlocks (empty when no article container was found)
    var blocks = readBlocks;
    if (!blocks.length) {
      blocks = document.body ? collectBlockObjs(document.body) : [];
      readBlocks = blocks;
    }
    var k = -1;
    for (var i = 0; i < blocks.length; i++) if (blocks[i].contains(rc.node)) { k = i; break; }
    if (k < 0) return { error: "not-in-text" };
    var r = document.createRange();
    if (blocks[k].isRun) r.setStartBefore(blocks[k].nodes[0]); else r.selectNodeContents(blocks[k]);
    r.setEnd(rc.node, rc.offset);
    var before = rangeTextNoRuby(r); // rt/rp are not in the read text, so they do not count toward the offset
    var off = blocks[k].isRun ? before.replace(/\s+/g, " ").replace(/^\s+/, "").length : before.length;
    var own = (blocks[k].innerText || "").replace(/^\s+/, "");
    var start = window.RAText.wordStartAt(own, off);
    var parts = [];
    if (start >= 0) parts.push(own.slice(start).trim());
    for (var j = k + 1; j < blocks.length; j++) {
      var t = (blocks[j].innerText || "").trim();
      if (t) parts.push(t);
    }
    var text = window.RAText.normalizeExtractedText(parts.join("\n\n"));
    return text ? { text: text, startsAtWord: start >= 0 } : { error: "not-in-text" };
  }

  function withStoredLang(msg, go) {
    if (msg && msg.lang && msg.lang !== "stored") { go(msg.lang, msg.prefLang); return; }
    if (!window.RAStore || !RAStore.loadSettings) { go("en-US"); return; }
    RAStore.loadSettings(function (st) { go(st.lang || "en-US", st.manualLang || undefined); });
  }

  function readFromPoint(msg, cb) {
    if (msg && msg.inFrame) {
      toast("Read from here does not work inside an embedded frame. Right-click the page text outside it.");
      cb({ ok: false, reason: "in-frame" });
      return;
    }
    var res = textFromPoint();
    if (res.error) {
      toast(res.error === "no-point"
        ? "Read from here: right-click a word in the page text first."
        : "Read from here works on the page's article text. This spot is outside it (menus, sidebars, images and text drawn on a canvas are not read).");
      cb({ ok: false, reason: res.error });
      return;
    }
    // lang "stored" (the context menu): the user's saved language mode, English when none.
    withStoredLang(msg, function (lang, pref) {
      startReading(res.text, msg.rate, function (r) {
        if (!r.ok) toast(r.reason === "no-lang-voice" ? "No voice for " + (r.langLabel || "this language") + ". Installed voice languages: " + (r.installed || "none") + "."
          : r.reason === "voice-unavailable" ? voiceUnavailableMsg(r)
          : "ReadAloud could not start reading here (" + (r.reason || "unknown") + ").");
        cb(r);
      }, lang, true, pref);
    });
  }

  // In an isolated content-script world chrome.runtime is always present;
  // the guard lets tests load this file in a plain page context.
  function handleMessage(msg, sender, sendResponse) {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case "READ_PAGE": {
        var text = extractPageText();
        startReading(text, msg.rate, sendResponse, msg.lang, false, msg.prefLang);
        break;
      }
      case "READ_SELECTION": {
        var sel = getSelectionText();
        if (!sel || sel.trim().length < 2) {
          sendResponse({ ok: false, reason: "no-selection" });
        } else {
          startReading(sel, msg.rate, sendResponse, msg.lang, false, msg.prefLang);
        }
        break;
      }
      case "READ_FROM_POINT": readFromPoint(msg, sendResponse); break;
      case "PAUSE": if (engine) engine.pause(); sendResponse(engine ? engine.getState() : null); break;
      case "RESUME": if (engine) engine.resume(); sendResponse(engine ? engine.getState() : null); break;
      case "STOP":
        readAttempt++; // invalidate pending voice/probe callbacks from the attempt being stopped
        if (engine) engine.stop();
        removeControlBar();
        sendResponse({ ok: true });
        break;
      case "SET_RATE":
        if (engine) engine.setRate(msg.rate);
        sendResponse({ ok: true });
        break;
      case "STATE":
        sendResponse(engine ? engine.getState() : { state: "idle", index: 0, total: 0 });
        break;
    }
    return true;
  }
  if (window.chrome && chrome.runtime && chrome.runtime.onMessage && !window.__readAloudDispatcher) {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      // When the popup-installed dispatcher exists it owns delivery; this
      // listener stays silent so messages are handled exactly once.
      if (window.__readAloudDispatcher) return undefined;
      return handleMessage(msg, sender, sendResponse);
    });
  }
  // Extraction hook: invisible to the page (isolated world), used by the
  // cross-browser extraction tests that load this file directly.
  window.__readAloudExtract = function () { return extractPageText(); };
  // Message hook for the cross-browser message-flow driver: routes the same
  // protocol messages through the same handler where a test environment
  // cannot deliver messages to injected-script listeners.
  window.__readAloudMessage = function (msg) {
    return new Promise(function (resolve) { handleMessage(msg, null, resolve); });
  };
})();
