/* TEST-ONLY probe (not part of the shipped artifact). Counts Web Worker creation and termination,
 records document visibility changes, ticks a timer, and for the stall study records every worker
 message in both directions, every decodeAudioData call, and long tasks. It wraps constructors and
 methods only and changes no behaviour. */
(function () {
 var T = function () { return Math.round(performance.now()); };
 var W = window.Worker;
 window.__wk = { created: 0, killed: 0, ids: [] };
 window.__vis = [];
 window.__ticks = [];
 window.__wkmsg = [];
 window.__dec = [];
 window.__long = [];
 function key(m) {
   try {
     if (m === null || m === undefined) return "null";
     if (typeof m !== "object") return typeof m;
     if (m.type) return String(m.type).slice(0, 24);
     var k = Object.keys(m);
     return k.length ? String(k[0]).slice(0, 24) : "obj";
   } catch (e) { return "err"; }
 }
 function sz(m) { try { return JSON.stringify(m).length; } catch (e) { return -1; } }
 document.addEventListener("visibilitychange", function () { window.__vis.push([Date.now(), document.visibilityState]); });
 setInterval(function () { window.__ticks.push(Date.now()); }, 500);
 if (W) {
   function Wrapped(url, opts) {
     var w = new W(url, opts);
     var id = ++window.__wk.created;
     w.__probeId = id;
     window.__wk.ids.push(id);
     window.__wk.last = id;
     try {
       w.addEventListener("message", function (e) {
         var d = e && e.data;
         window.__wkmsg.push({ p: T(), dir: "in", wid: id, jid: (d && d.id), ms: (d && typeof d.ms === "number") ? d.ms : null, ab: (d && d.ab && d.ab.byteLength) ? d.ab.byteLength : 0, k: key(d), s: sz(d) });
       });
     } catch (x) {}
     var t = w.terminate.bind(w);
     w.terminate = function () { window.__wk.killed++; window.__wk.lastKilled = id; return t(); };
     return w;
   }
   Wrapped.prototype = W.prototype;
   var op = W.prototype.postMessage;
   W.prototype.postMessage = function (m) {
     try { window.__wkmsg.push({ p: T(), dir: "out", wid: this.__probeId || 0, jid: (m && m.id), len: (m && typeof m.text === "string") ? m.text.length : -1, type: (m && m.type) || null, k: key(m), s: sz(m) }); } catch (x) {}
     return op.apply(this, arguments);
   };
   window.Worker = Wrapped;
 }
 try {
   var AC = window.AudioContext || window.webkitAudioContext;
   if (AC && AC.prototype && AC.prototype.decodeAudioData) {
     var dd = AC.prototype.decodeAudioData;
     AC.prototype.decodeAudioData = function (buf, ok, bad) {
       var i = window.__dec.push({ p: T(), bytes: (buf && buf.byteLength) || 0 }) - 1;
       function fin(b) { if (window.__dec[i].done) return; window.__dec[i].done = T(); try { window.__dec[i].dur = b ? Math.round(b.duration * 1000) : null; } catch (x) {} }
       function fail(e) { window.__dec[i].err = String((e && e.message) || e).slice(0, 60); }
       var r = dd.call(this, buf, function (b) { fin(b); if (ok) return ok(b); }, function (e) { fail(e); if (bad) return bad(e); });
       if (r && typeof r.then === "function") r.then(fin, fail);
       return r;
     };
   }
 } catch (e) {}
 try {
   if (window.PerformanceObserver) {
     var po = new PerformanceObserver(function (l) {
       var es = l.getEntries();
       for (var i = 0; i < es.length; i++) window.__long.push({ p: Math.round(es[i].startTime), d: Math.round(es[i].duration), n: String(es[i].name || "").slice(0, 20) });
     });
     po.observe({ entryTypes: ["longtask"] });
   }
 } catch (e) {}
})();
