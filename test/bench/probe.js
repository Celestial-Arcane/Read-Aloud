/* TEST-ONLY probe (not part of the shipped artifact): counts Web Worker creation and termination,
   records document visibility changes, and ticks a timer so a run can see whether timers fire while
   the tab is hidden. It wraps the constructor and terminate only, and listens. */
(function () {
  var W = window.Worker;
  window.__wk = { created: 0, killed: 0, ids: [] };
  window.__vis = [];
  window.__ticks = [];
  document.addEventListener("visibilitychange", function () {
    window.__vis.push([Date.now(), document.visibilityState]);
  });
  setInterval(function () { window.__ticks.push(Date.now()); }, 500);
  if (!W) return;
  function Wrapped(url, opts) {
    var w = new W(url, opts);
    var id = ++window.__wk.created;
    w.__probeId = id;
    window.__wk.ids.push(id);
    window.__wk.last = id;
    var t = w.terminate.bind(w);
    w.terminate = function () { window.__wk.killed++; window.__wk.lastKilled = id; return t(); };
    return w;
  }
  Wrapped.prototype = W.prototype;
  window.Worker = Wrapped;
})();
