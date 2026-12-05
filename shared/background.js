/*
 * "Read from here" context-menu item. Right-click a word, choose the item, and
 * reading starts at that word and continues to the end of the page text.
 * The page remembers the click (content/right-click-point.js); this script
 * only adds the menu entry and starts the reader in the clicked tab.
 */
(function () {
  "use strict";
  var ID = "readaloud-read-from-here";
  var INJECT_FILES = ["/shared/store.js", "/shared/text.js", "/shared/tts-engine.js", "/shared/piper-bridge.js", "/content/read-page.js"];

  function addMenu() {
    chrome.contextMenus.removeAll(function () {
      chrome.contextMenus.create({ id: ID, title: "Read from here (ReadAloud)", contexts: ["page", "selection", "link"] });
    });
  }
  chrome.runtime.onInstalled.addListener(addMenu);
  if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(addMenu);

  function readFromHere(tab, info) {
    var inFrame = !!(info && typeof info.frameId === "number" && info.frameId > 0); // right-click was inside an embedded frame
    if (!tab || tab.id == null) return Promise.resolve();
    return chrome.scripting.executeScript({ target: { tabId: tab.id }, files: INJECT_FILES }).then(function () {
      // Runs in the same isolated world as the injected reader, so the
      // reader's handler is called directly (no runtime message needed).
      return chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [inFrame],
        func: function (inFrameArg) {
          return typeof window.__readAloudMessage === "function"
            ? window.__readAloudMessage({ type: "READ_FROM_POINT", lang: "stored", inFrame: inFrameArg }) : { ok: false, reason: "not-ready" };
        }
      });
    }).catch(function () { /* restricted page: nothing to read */ });
  }

  chrome.contextMenus.onClicked.addListener(function (info, tab) {
    if (info.menuItemId === ID) readFromHere(tab, info);
  });

  /* ---- Piper for "Read from here" (prototype): content script -> this router -> offscreen host -> events back ---- */
  var HOST_PATH = "piper/host.html", creating = null, router = null;
  try { importScripts("/shared/piper-bridge.js", "/shared/piper-router.js"); } catch (e) {}
  function hostUrl() { return chrome.runtime.getURL(HOST_PATH); }
  // Chromium: offscreen document. Firefox (event page, has a DOM, no offscreen API): the host is a same-extension iframe inside the background page.
  var FF_LOCAL = typeof document !== "undefined" && !!document.documentElement && !(chrome.offscreen && chrome.offscreen.createDocument);
  var hostFrame = null;
  function hostAvailable() { return !!(self.RAPiperRouter && self.RAPiperBridge && ((chrome.offscreen && chrome.runtime.getContexts) || FF_LOCAL)); }
  function sendEv(s, ev) {
    var opt = s.documentId ? { documentId: s.documentId } : { frameId: s.frameId };
    try { var p = chrome.tabs.sendMessage(s.tabId, ev, opt); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }
  function ensureHostLocal() {
    if (hostFrame && hostFrame.isConnected) return Promise.resolve(false);
    return new Promise(function (res) {
      var f = document.createElement("iframe"); f.src = HOST_PATH; f.style.display = "none"; f.title = "ReadAloud Piper host";
      f.addEventListener("load", function () { res(true); }); hostFrame = f; document.documentElement.appendChild(f);
    });
  }
  function ensureHost() {
    if (FF_LOCAL) return ensureHostLocal();
    return chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [hostUrl()] }).then(function (c) {
      if (c.length) return false;
      // WORKERS: the AUDIO_PLAYBACK reason kills the document after 30 s without audio, which a long first synthesis does not survive; the host asks for an explicit close when idle.
      if (!creating) creating = chrome.offscreen.createDocument({ url: HOST_PATH, reasons: ["WORKERS"], justification: "Run the Piper speech worker for the page being read aloud" }).then(function () { creating = null; }, function (e) { creating = null; throw e; });
      return creating.then(function () { return true; });
    });
  }
  function postHost(sender, msg, tries) {
    return chrome.runtime.sendMessage({ ra: "piper-host", sender: sender, msg: msg }).catch(function (e) {
      if ((tries || 0) < 15 && /Receiving end does not exist|Could not establish connection/i.test(String(e && e.message))) return new Promise(function (r) { setTimeout(r, 200); }).then(function () { return postHost(sender, msg, (tries || 0) + 1); });
      throw e;
    });
  }
  var ready = Promise.resolve();
  if (hostAvailable()) {
    router = self.RAPiperRouter.create({
      bridge: self.RAPiperBridge, runtimeId: chrome.runtime.id, hostUrl: hostUrl(), sendEv: sendEv, ensureHost: ensureHost, postHost: postHost,
      validate: function (s, sid) { var opt = s.documentId ? { documentId: s.documentId } : { frameId: s.frameId }; return chrome.tabs.sendMessage(s.tabId, { ra: "piper-ping", sid: sid }, opt).then(function (r) { return !!(r && r.ok && r.sid === sid); }, function () { return false; }); },
      tabClosed: function (tabId) { try { var p = chrome.runtime.sendMessage({ ra: "piper-host", op: "tabClosed", tabId: tabId }); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
      save: function (sess) { if (chrome.storage && chrome.storage.session) { var o = {}; Object.keys(sess).forEach(function (k) { o[k] = { sid: sess[k].sid, sender: sess[k].sender }; }); chrome.storage.session.set({ raPiperSessions: o }); } }
    });
    // The worker can be stopped and restarted; sessions live in session storage (memory only, cleared when the browser closes).
    if (chrome.storage && chrome.storage.session) ready = chrome.storage.session.get("raPiperSessions").then(function (r) { return router.restore(r && r.raPiperSessions); }, function () {});
    chrome.runtime.onConnect.addListener(function (port) {
      if (!port || port.name !== "piper-host" || !port.sender || port.sender.id !== chrome.runtime.id || port.sender.tab || String(port.sender.url || "").indexOf(hostUrl()) !== 0) { try { port.disconnect(); } catch (e) {} return; }
      port.onDisconnect.addListener(function () { if (FF_LOCAL) { if (!(hostFrame && hostFrame.isConnected)) ready.then(function () { router.hostGone(); }); return; } ready.then(function () { chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [hostUrl()] }).then(function (c) { if (!c.length) router.hostGone(); }); }); });
    });
    if (chrome.tabs && chrome.tabs.onRemoved) chrome.tabs.onRemoved.addListener(function (id) { ready.then(function () { router.endTab(id); }); });
    if (chrome.tabs && chrome.tabs.onUpdated) chrome.tabs.onUpdated.addListener(function (id, info) { if (info && info.status === "loading") ready.then(function () { router.endTab(id); }); });
  }
  /* ---- Background Piper voice downloads: the Piper host document (offscreen on Chromium, a
     background iframe on Firefox) also runs the download agent (shared/dl-agent.js), so a download
     keeps running when the toolbar popup closes. One offscreen document is all Chromium allows, so
     the agent lives in the host instead of its own document. ---- */
  function ensureDl() { return ensureHost(); }
  function dlPing(tries) {
    return chrome.runtime.sendMessage({ ra: "piper-dl", cmd: "state" }).catch(function (e) {
      if ((tries || 0) < 15 && /Receiving end does not exist|Could not establish connection/i.test(String(e && e.message))) return new Promise(function (r) { setTimeout(r, 200); }).then(function () { return dlPing((tries || 0) + 1); });
      throw e;
    });
  }
  // Firefox may stop an idle event page. That ends the iframe, worker and any playing speech, so the owner is told with an error (best effort, runs under the browser's suspend time limit); nothing is replayed.
  if (FF_LOCAL && chrome.runtime.onSuspend) chrome.runtime.onSuspend.addListener(function () { try { if (router) router.hostGone(); } catch (e) {} });
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !sender || sender.id !== chrome.runtime.id) return;
    if (msg.ra === "piper-probe") { if (sender.tab) sendResponse({ ok: !!router, host: !!router, kind: FF_LOCAL ? "event-page-iframe" : "offscreen" }); return; } // lets the page know whether a host exists in this browser
    if (msg.ra === "piper-host-keepalive") { if (!sender.tab) { try { sendResponse({ ok: true }); } catch (e) {} } return; } // long-synthesis keepalive from the host: traffic only, nothing routed
    if (msg.ra === "piper-host-idle") { if (!sender.tab && chrome.offscreen && chrome.offscreen.closeDocument && chrome.storage && chrome.storage.session) { chrome.storage.session.get("raPiperSessions").then(function (r) { if (r && r.raPiperSessions && Object.keys(r.raPiperSessions).length) return; try { var cp = chrome.offscreen.closeDocument(); if (cp && cp.catch) cp.catch(function () {}); } catch (e) {} }, function () {}); } return; } // close the WORKERS-reason document only when no session survives (session storage is restored after an SW restart, so a live read always blocks the close)
    var ownPage = String(sender.url || "").indexOf(chrome.runtime.getURL("")) === 0; /* extension pages only, never content scripts: a content script's sender.url is the web page */
    if (msg.ra === "piper-dl-keepalive") { if (ownPage) { try { sendResponse({ ok: true }); } catch (e) {} } return; } /* download-in-flight keepalive: traffic only */
    if (msg.ra === "piper-dl-ensure") {
      if (!ownPage) return;
      ensureDl().then(function () { return dlPing(0); }).then(function (r) { sendResponse({ ok: true, state: r || {} }); }, function (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); });
      return true;
    }
    if (!router) return;
    if (msg.ra === "piper") ready.then(function () { router.onPage(msg, sender); });
    else if (msg.ra === "piper-host-ev") ready.then(function () { router.onHostEvent(msg, sender); });
  });
  // Dark mode state is per tab and must die with the injected CSS: the browser drops
  // insertCSS styles on navigation, so the popup's stored flag is cleared at the same moment.
  if (chrome.tabs && chrome.tabs.onUpdated && chrome.storage && chrome.storage.session) {
    chrome.tabs.onUpdated.addListener(function (tabId, info) {
      if (info && info.status === "loading") {
        try { var rm = chrome.storage.session.remove("darkmode:" + tabId); if (rm && rm.catch) rm.catch(function () {}); } catch (e) {}
      }
    });
  }
  self.__raReadFromHere = readFromHere; // entry point for the automated tests
})();
