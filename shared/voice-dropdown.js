/* shared/voice-dropdown.js — accessible custom voice listbox with inline per-voice download.
 *
 * Why not a native <select>: option elements cannot contain icons, buttons or progress indicators,
 * so the per-voice download arrow + circular progress the user asked for cannot live inside one.
 * The native select stays in the DOM as the state store (value + change events drive the rest of the
 * page exactly as before) and as the no-JS fallback: it is only hidden once this component is ready.
 *
 * Keyboard: Enter/Space/ArrowDown on the button opens; ArrowUp/ArrowDown/Home/End move the active
 * option (aria-activedescendant); Enter/Space on a downloadable voice STARTS THE DOWNLOAD (does not
 * select); Enter while downloading cancels; Enter on any other voice selects it and closes;
 * Esc closes and returns focus to the button; Tab closes.
 * ARIA: button aria-haspopup=listbox/aria-expanded; list role=listbox; rows role=option with
 * aria-selected; the live progress control is role=progressbar with aria-valuenow/min/max and an
 * accessible name; the download/cancel control keeps an accessible name that says what it does.
 */
"use strict";
window.VoiceDropdown = (function () {
  var ARROW_SVG = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3v10"/><polyline points="5.5 9 10 13.5 14.5 9"/><path d="M4 17h12"/></svg>';
  var CARET_SVG = '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 7.5 10 12.5 15 7.5"/></svg>';

  function isPiperValue(v) { return typeof v === "string" && v.indexOf("piper:") === 0; }
  function piperIdOf(v) { return v.slice(6); }

  function ring(pct) {
    var R = 7, C = 2 * Math.PI * R, off = C * (1 - pct / 100);
    return '<svg class="vdd-ring" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">' +
      '<circle cx="10" cy="10" r="' + R + '" fill="none" stroke="currentColor" stroke-opacity="0.25" stroke-width="2.5"/>' +
      '<circle cx="10" cy="10" r="' + R + '" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 10 10)"/></svg>';
  }

  function attach(select, opts) {
    opts = opts || {};
    var sid = select.id || "voice";
    var btnId = sid + "-vdd-button", listId = sid + "-vdd-listbox";
    var open = false, activeIdx = -1, rows = [], jobs = {}; /* piperId -> {cancel} */

    var btn = document.createElement("button");
    btn.type = "button"; btn.id = btnId; btn.className = "vdd-button";
    btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
    var lbl = select.closest("label");
    /* The label's own words only ("Voice"): its textContent also holds every option's text. */
    var labelText = "Voice";
    if (lbl) { for (var ln = lbl.firstChild; ln; ln = ln.nextSibling) { if (ln.nodeType === 3 && ln.nodeValue.trim()) { labelText = ln.nodeValue.trim(); break; } } }
    btn.setAttribute("aria-labelledby", (select.getAttribute("aria-labelledby") || "") || "");
    if (lbl && lbl.id) btn.setAttribute("aria-labelledby", lbl.id + " " + btnId);

    var list = document.createElement("div");
    list.id = listId; list.className = "vdd-listbox"; list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", labelText);
    list.hidden = true;
    btn.setAttribute("aria-controls", listId);

    select.classList.add("vdd-native"); select.setAttribute("aria-hidden", "true"); select.tabIndex = -1;
    select.parentNode.insertBefore(btn, select.nextSibling);
    select.parentNode.insertBefore(list, btn.nextSibling);

    /* Download failures are reported in a visible bar under the listbox and announced via role=alert.
       It is a sibling of the listbox (never a child) so the listbox keeps only role=option children. */
    var errbar = document.createElement("div");
    errbar.className = "vdd-errbar"; errbar.setAttribute("role", "alert"); errbar.hidden = true;
    select.parentNode.insertBefore(errbar, list.nextSibling);
    var lastErr = null; /* { id, text } — most recent download failure on this page */
    function shortErr(msg) {
      msg = String(msg || "");
      if (/quota/i.test(msg)) return "the browser has no storage space left for it (storage quota exceeded)";
      if (/checksum|does not match/i.test(msg)) return "the file did not match its checksum";
      var http = msg.match(/HTTP (\d+)/i);
      if (http) return "the server answered HTTP " + http[1];
      if (/incomplete|\bbytes\b/i.test(msg)) return "the connection stopped mid-download";
      if (/stalled/i.test(msg)) return "the connection stalled and no data arrived for 30 seconds - try again";
      if (/unavailable|failed to start/i.test(msg)) return "the download could not start";
      return "the download stopped";
    }
    function errLabelFor(id) {
      for (var i = 0; i < select.options.length; i++) {
        var o = select.options[i];
        if (piperIdForOption(o) === id) return o.textContent;
      }
      return id;
    }
    function updateErrbar() {
      /* A failure stays visible whether or not the listbox is open: the user who closed the dropdown
         mid-download still needs to see that it failed. Cleared on retry start or success. */
      if (!lastErr) { errbar.hidden = true; errbar.textContent = ""; return; }
      var t = errLabelFor(lastErr.id) + ": download failed (" + lastErr.text + "). Use the arrow to try again.";
      if (errbar.textContent !== t) errbar.textContent = t; /* re-setting an unchanged alert would re-announce it on every rebuild */
      errbar.hidden = false;
    }

    /* Options normally carry the voiceURI as their value ("piper:<id>"). Pages that use a different
       value scheme (the reader uses numeric indexes into speechSynthesis.getVoices()) pass a resolver. */
    function piperIdForOption(o) {
      if (opts.piperIdOfOption) { try { return opts.piperIdOfOption(o) || null; } catch (e) { return null; } }
      return isPiperValue(o.value) ? piperIdOf(o.value) : null;
    }
    function currentText() { var o = select.options[select.selectedIndex]; return o ? o.textContent : ""; }
    function paintButton() { if (!btn.getAttribute("aria-labelledby")) btn.setAttribute("aria-label", labelText + ": " + currentText()); btn.innerHTML = '<span class="vdd-current"></span>' + CARET_SVG; btn.querySelector(".vdd-current").textContent = currentText(); }

    var dlState = {}; /* piperId -> true once known downloaded. Lives OUTSIDE rows: rebuild() replaces rows,
                         and resetting this map there made every downloaded voice flash its download arrow
                         for one async probe round after any re-render (e.g. right when a download finished). */
    function optState(o) { /* -> "plain" | "download" | "downloading" */
      var id = piperIdForOption(o);
      if (!id) return "plain";
      if (jobs[id]) return "downloading";
      if (window.PIPER_PACKAGED && window.PIPER_PACKAGED[id]) return "plain"; /* shipped in the package: ready, nothing to fetch */
      return dlState[id] ? "plain" : "download";
    }

    function rebuild() {
      var keepOpen = open;
      /* Progress broadcasts re-render the list; without this, the focused download
         arrow/ring is destroyed and focus falls to <body> (Escape dead, focus lost).
         Remember the focused voice and restore it on the new element after the rebuild. */
      var focusVoice = null;
      if (keepOpen) { var ae = document.activeElement; if (ae && list.contains(ae) && ae.dataset && ae.dataset.voice) focusVoice = ae.dataset.voice; }
      list.innerHTML = ""; rows = [];
      var p = [];
      Array.prototype.forEach.call(select.options, function (o, i) {
        var row = document.createElement("div");
        row.className = "vdd-option"; row.id = sid + "-vdd-opt-" + i;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(o.value === select.value));
        row.dataset.value = o.value;
        var name = document.createElement("span"); name.className = "vdd-name"; name.textContent = o.textContent;
        var pid0 = piperIdForOption(o);
        if (pid0) {
          var id = pid0;
          var st = optState(o);
          if (st !== "plain") {
            var d = document.createElement("button");
            d.type = "button"; d.className = "vdd-dl"; d.tabIndex = -1; d.dataset.voice = id;
            var sizeMB = window.PIPER_PINS && window.PIPER_PINS[id] ? window.PIPER_PINS[id].sizeMB : 0;
            if (st === "download") { d.innerHTML = ARROW_SVG; d.setAttribute("aria-label", "Download " + o.textContent.replace(/\s*\(.*$/, "") + " (" + sizeMB + " MB)"); d.title = d.getAttribute("aria-label"); }
            else { var jv = jobView(id, o.textContent.replace(/\s*\(.*$/, "")), jp = jv.pct; d.innerHTML = jv.html; d.setAttribute("aria-label", jv.label); d.dataset.k = jv.key; d.title = "Cancel download";
              d.setAttribute("role", "progressbar"); d.setAttribute("aria-valuemin", "0"); d.setAttribute("aria-valuemax", "100"); d.setAttribute("aria-valuenow", String(jp)); }
            d.addEventListener("click", function (e) { e.stopPropagation(); onDownloadActivate(id, o.textContent); });
            row.appendChild(d);
          }
          row.classList.add("vdd-piper");
          p.push(storedProbe(id));
        }
        row.appendChild(name);
        row.addEventListener("click", function () { onRowActivate(i); });
        list.appendChild(row); rows.push(row);
      });
      Promise.all(p).then(function () { paintStates(); });
      if (keepOpen) syncActive();
      updateErrbar();
      if (focusVoice) {
        var nf = list.querySelector('.vdd-dl[data-voice="' + focusVoice + '"]');
        if (nf) nf.focus(); else btn.focus(); /* the voice finished and its row lost the arrow: land on the button, not <body> */
      }
    }

    /* downloaded-state cache, probed per piper id */
    function storedProbe(id) {
      if (jobs[id]) return Promise.resolve();
      if (window.PIPER_PACKAGED && window.PIPER_PACKAGED[id]) { dlState[id] = true; return Promise.resolve(); }
      return window.RAPiperDL.storedSizeOk(id).then(function (ok) { dlState[id] = !!ok; }, function () { dlState[id] = false; });
    }
    function paintStates() {
      Array.prototype.forEach.call(select.options, function (o, i) {
        var id = piperIdForOption(o);
        if (!id) return;
        var row = rows[i];
        if (!row) return;
        var st = optState(o);
        var existing = row.querySelector(".vdd-dl");
        if (st === "plain" && existing) existing.remove();
        if (st === "download" && !existing) rebuild();
      });
    }

    function nameFor(id) {
      var n = id;
      Array.prototype.forEach.call(select.options, function (o) { if (piperIdForOption(o) === id) n = o.textContent; });
      return (n || "").replace(/\s*\(.*$/, "");
    }
    /* What the ring button shows for a running job: the percentage, or "Verifying…" once the download is complete and the
       checksum check (and save) is running. The ring stays full and visible during verification. */
    function jobView(id, name) {
      var j = jobs[id] || {};
      var pct = j.total ? Math.min(100, Math.round(j.loaded / j.total * 100)) : 0;
      if (j.phase === "verify") {
        return { pct: 100, key: "verify", html: ring(100) + '<span class="vdd-pct vdd-verify">Verifying\u2026</span>',
                 label: "Verifying " + name + ". Download complete, checking the file. Activate to cancel." };
      }
      return { pct: pct, key: String(pct), html: ring(pct) + '<span class="vdd-pct">' + pct + "%</span>",
               label: "Downloading " + name + ", " + pct + " percent. Activate to cancel." };
    }
    function paintProg(id) {
      var d = list.querySelector('.vdd-dl[data-voice="' + id + '"]');
      if (!d) return;
      var v = jobView(id, nameFor(id));
      if (d.dataset.k !== v.key) {
        d.innerHTML = v.html; d.dataset.k = v.key;
        d.setAttribute("aria-valuenow", String(v.pct));
        d.setAttribute("aria-label", v.label);
      }
    }
    /* Downloads run in the background download agent (shared/dl-agent.js): a toolbar popup that closes
       mid-download does not stop it, and a reopened page resumes the ring from the agent's state. */
    function dlSend(m) { return chrome.runtime.sendMessage(m); }
    function onRemoved(id) {
      if (!id) return;
      delete jobs[id];
      dlState[id] = false;
      rebuild();
    }
    /* runtime.sendMessage skips the sender's own frame, so the reader's removal also fires a
       local event for the list on that same page. */
    function onRemovedSoft(id) { /* files were cleared: forget "downloaded", but keep the ring of a download of this voice that has only just started */
      if (!id) return;
      if (jobs[id] && Date.now() - (jobs[id].startedAt || 0) < 4000) { dlState[id] = false; rebuild(); } else onRemoved(id);
    }
    window.addEventListener("ra-piper-removed", function (e) { onRemovedSoft(e && e.detail && e.detail.piperId); });

    chrome.runtime.onMessage.addListener(function (msg, sender) {
      if (!msg || msg.ra !== "piper-dl-ev") return;
      if (!sender || sender.id !== chrome.runtime.id || String(sender.url || "").indexOf(chrome.runtime.getURL("")) !== 0) return; /* the download agent only */
      var id = msg.piperId;
      if (msg.kind === "prog") {
        if (!jobs[id]) { jobs[id] = { startedAt: Date.now() }; rebuild(); }
        jobs[id].loaded = msg.loaded; jobs[id].total = msg.total;
        paintProg(id);
      } else if (msg.kind === "phase") {
        if (!jobs[id]) { jobs[id] = { startedAt: Date.now() }; }
        jobs[id].phase = msg.phase; rebuild();
      } else if (msg.kind === "done") {
        delete jobs[id];
        if (lastErr && lastErr.id === id) lastErr = null;
        dlState[id] = true;
        rebuild();
        if (opts.onStateChange) opts.onStateChange(id, "downloaded");
        if (select.value === "piper:" + id) select.dispatchEvent(new Event("change"));
      } else if (msg.kind === "removed") { /* "Remove downloaded voice" or a cancelled download's sweep cleared the files */
        onRemovedSoft(id);
      } else if (msg.kind === "error") {
        if (jobs[id] && jobs[id].starting && /cancelled/.test(String(msg.message || ""))) return; /* the cancel overtook the start: it is sent again once the start has reached the agent */
        var had = !!jobs[id];
        delete jobs[id];
        if (had && !/cancelled/.test(String(msg.message || ""))) {
          lastErr = { id: id, text: shortErr(msg.message) };
          if (opts.onStateChange) opts.onStateChange(id, "failed", msg.message);
        }
        rebuild();
      }
    });
    function onDownloadActivate(id, label) {
      if (jobs[id]) { /* second activation cancels, but ignore a double-click bounce right at the start */
        if (Date.now() - (jobs[id].startedAt || 0) < 500) return;
        jobs[id].cancelling = true; /* if the start had not reached the agent yet, the cancel is sent again once it has */
        try { var c = dlSend({ ra: "piper-dl", cmd: "cancel", piperId: id }); if (c && c.catch) c.catch(function () {}); } catch (e) {}
        return; /* the agent's "cancelled" event resets the row */
      }
      jobs[id] = { startedAt: Date.now(), loaded: 0, total: 0, starting: true };
      if (lastErr && lastErr.id === id) lastErr = null;
      rebuild();
      dlSend({ ra: "piper-dl-ensure" }).then(function (r) {
        if (!r || r.ok === false) throw new Error((r && r.error) || "the background download agent is unavailable");
        return dlSend({ ra: "piper-dl", cmd: "start", piperId: id });
      }).then(function (r2) {
        if (r2 && r2.ok === false) throw new Error(r2.error || "the download failed to start");
        if (jobs[id]) jobs[id].starting = false;
        if (jobs[id] && jobs[id].cancelling) { var c2 = dlSend({ ra: "piper-dl", cmd: "cancel", piperId: id }); if (c2 && c2.catch) c2.catch(function () {}); }
      }).catch(function (e) {
        if (jobs[id]) {
          delete jobs[id];
          lastErr = { id: id, text: shortErr(e && e.message) };
          rebuild();
          if (opts.onStateChange) opts.onStateChange(id, "failed", String(e && e.message || e));
        }
      });
    }

    function onRowActivate(i) {
      var o = select.options[i];
      if (!o) return;
      var pid = piperIdForOption(o);
      if (pid && optState(o) !== "plain") { onDownloadActivate(pid, o.textContent); return; } /* download, not select */
      select.value = o.value;
      select.dispatchEvent(new Event("change"));
      paintButton();
      close(true);
    }

    function syncActive() {
      if (activeIdx < 0 || activeIdx >= rows.length) activeIdx = Math.max(0, select.selectedIndex);
      rows.forEach(function (r, i) { r.classList.toggle("vdd-active", i === activeIdx); });
      list.setAttribute("aria-activedescendant", rows[activeIdx] ? rows[activeIdx].id : "");
      var el = rows[activeIdx]; if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
    }
    function openList() {
      if (open) return;
      open = true; list.hidden = false; btn.setAttribute("aria-expanded", "true");
      activeIdx = Math.max(0, select.selectedIndex); syncActive();
      updateErrbar();
      document.addEventListener("pointerdown", onDocPointer, true);
      document.addEventListener("keydown", onDocKey, true);
    }
    function close(focus) {
      if (!open) return;
      open = false; list.hidden = true; btn.setAttribute("aria-expanded", "false");
      updateErrbar();
      document.removeEventListener("pointerdown", onDocPointer, true);
      document.removeEventListener("keydown", onDocKey, true);
      if (focus) btn.focus();
    }
    function onDocPointer(e) { if (!list.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close(false); }

    btn.addEventListener("click", function () { open ? close(false) : openList(); });
    btn.addEventListener("keydown", function (e) {
      if (!open) {
        if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " " || e.key === "ArrowUp") { e.preventDefault(); openList(); }
        return;
      }
      if (e.key === "ArrowDown") { e.preventDefault(); activeIdx = Math.min(rows.length - 1, activeIdx + 1); syncActive(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); syncActive(); }
      else if (e.key === "Home") { e.preventDefault(); activeIdx = 0; syncActive(); }
      else if (e.key === "End") { e.preventDefault(); activeIdx = rows.length - 1; syncActive(); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRowActivate(activeIdx); }
      else if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "Tab") { close(false); }
    });

    /* Escape must close the listbox wherever focus is while it is open: rebuilds during
       progress broadcasts can move focus, and the arrow buttons inside the list take focus
       when clicked. Same capture pattern as the outside-pointer closer. */
    function onDocKey(e) { if (e.key === "Escape" && open) { e.preventDefault(); close(true); } }

    try {
      /* Resume rings for downloads already running. A plain state query (no ensure): when no agent
         document exists there are no running downloads, so an unanswered query means "nothing". */
      dlSend({ ra: "piper-dl", cmd: "state" }).then(function (r) {
        var d = r && r.downloads;
        if (!d) return;
        Object.keys(d).forEach(function (id) { jobs[id] = { startedAt: Date.now(), loaded: d[id].loaded, total: d[id].total, phase: d[id].phase || null }; });
        if (Object.keys(d).length) rebuild();
      }, function () {});
    } catch (e) {}

    select.addEventListener("change", paintButton);
    new MutationObserver(function () { rebuild(); paintButton(); }).observe(select, { childList: true });

    rebuild(); paintButton();
    return { rebuild: rebuild, button: btn, list: list, isOpen: function () { return open; } };
  }

  return { attach: attach, isPiperValue: isPiperValue, piperIdOf: piperIdOf };
})();
