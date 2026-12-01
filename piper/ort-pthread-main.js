var ortWasmThreaded=function(t = {}) {
        function n() {
          return K.buffer != ce.buffer && ne(), ce;
        }
        function f() {
          return K.buffer != ce.buffer && ne(), ke;
        }
        function i() {
          return K.buffer != ce.buffer && ne(), ge;
        }
        function m() {
          return K.buffer != ce.buffer && ne(), Oe;
        }
        function c() {
          return K.buffer != ce.buffer && ne(), ue;
        }
        var s = t, h, g, _ = new Promise((e, o) => {
          h = e, g = o;
        }), v = Object.assign({}, s), O = "./this.program", M = (e, o) => {
          throw o;
        }, P = typeof window == "object", U = typeof importScripts == "function", D = typeof process == "object" && typeof process.versions == "object" && typeof process.versions.node == "string", C = s.ENVIRONMENT_IS_PTHREAD || false, F = "";
        function W(e) {
          return s.locateFile ? s.locateFile(e, F) : F + e;
        }
        var Z, te, re;
        if (D) {
          var x = (sr(), nt(ir)), Q = (fr(), nt(ur));
          F = U ? Q.dirname(F) + "/" : __dirname + "/", Z = (e, o) => (e = de(e) ? new URL(e) : Q.normalize(e), x.readFileSync(e, o ? void 0 : "utf8")), re = (e) => (e = Z(e, true), e.buffer || (e = new Uint8Array(e)), e), te = (e, o, u, p = true) => {
            e = de(e) ? new URL(e) : Q.normalize(e), x.readFile(e, p ? void 0 : "utf8", (T, E) => {
              T ? u(T) : o(p ? E.buffer : E);
            });
          }, !s.thisProgram && 1 < process.argv.length && (O = process.argv[1].replace(/\\/g, "/")), process.argv.slice(2), M = (e, o) => {
            throw process.exitCode = e, o;
          }, global.Worker = Dn().Worker;
        } else (P || U) && (U ? F = self.location.href : typeof document < "u" && document.currentScript && (F = document.currentScript.src), typeof r < "u" && r && (F = r), F.startsWith("blob:") ? F = "" : F = F.substr(0, F.replace(/[?#].*/, "").lastIndexOf("/") + 1), D || (Z = (e) => {
          var o = new XMLHttpRequest();
          return o.open("GET", e, false), o.send(null), o.responseText;
        }, U && (re = (e) => {
          var o = new XMLHttpRequest();
          return o.open("GET", e, false), o.responseType = "arraybuffer", o.send(null), new Uint8Array(o.response);
        }), te = (e, o, u) => {
          var p = new XMLHttpRequest();
          p.open("GET", e, true), p.responseType = "arraybuffer", p.onload = () => {
            p.status == 200 || p.status == 0 && p.response ? o(p.response) : u();
          }, p.onerror = u, p.send(null);
        }));
        D && typeof performance > "u" && (global.performance = Un().performance);
        var Le = console.log.bind(console), he = console.error.bind(console);
        D && (Le = (...e) => x.writeSync(1, e.join(" ") + `
`), he = (...e) => x.writeSync(2, e.join(" ") + `
`));
        var $e = Le, se = he;
        Object.assign(s, v), v = null;
        var K, Ae, we = false, L, ce, ke, ge, Oe, ue;
        function ne() {
          var e = K.buffer;
          s.HEAP8 = ce = new Int8Array(e), s.HEAP16 = new Int16Array(e), s.HEAPU8 = ke = new Uint8Array(e), s.HEAPU16 = new Uint16Array(e), s.HEAP32 = ge = new Int32Array(e), s.HEAPU32 = Oe = new Uint32Array(e), s.HEAPF32 = new Float32Array(e), s.HEAPF64 = ue = new Float64Array(e);
        }
        var ut = 16777216;
        if (C) K = s.wasmMemory;
        else if (s.wasmMemory) K = s.wasmMemory;
        else if (K = new WebAssembly.Memory({ initial: ut / 65536, maximum: 65536, shared: true }), !(K.buffer instanceof SharedArrayBuffer)) throw se("requested a shared WebAssembly.Memory but the returned buffer is not a SharedArrayBuffer, indicating that while the browser has SharedArrayBuffer it does not have WebAssembly threads support - you may need to set a flag"), D && se("(on node you may need: --experimental-wasm-threads --experimental-wasm-bulk-memory and/or recent version)"), Error("bad memory");
        ne(), ut = K.buffer.byteLength;
        var Se = [], Ne = [], Me = [], Re = 0, Ce = null, be = null;
        function Ge() {
          if (Re--, Re == 0 && (Ce !== null && (clearInterval(Ce), Ce = null), be)) {
            var e = be;
            be = null, e();
          }
        }
        function oe(e) {
          throw e = "Aborted(" + e + ")", se(e), we = true, L = 1, e = new WebAssembly.RuntimeError(e + ". Build with -sASSERTIONS for more info."), g(e), e;
        }
        var ie = (e) => e.startsWith("data:application/octet-stream;base64,"), de = (e) => e.startsWith("file://"), Pe;
        Pe = "ort-wasm-threaded.wasm", ie(Pe) || (Pe = W(Pe));
        function xe(e) {
          if (re) return re(e);
          throw "both async and sync fetching of the wasm failed";
        }
        function We(e) {
          if (P || U) {
            if (typeof fetch == "function" && !de(e)) return fetch(e, { credentials: "same-origin" }).then((o) => {
              if (!o.ok) throw `failed to load wasm binary file at '${e}'`;
              return o.arrayBuffer();
            }).catch(() => xe(e));
            if (te) return new Promise((o, u) => {
              te(e, (p) => o(new Uint8Array(p)), u);
            });
          }
          return Promise.resolve().then(() => xe(e));
        }
        function ft(e, o, u) {
          return We(e).then((p) => WebAssembly.instantiate(p, o)).then(u, (p) => {
            se(`failed to asynchronously prepare wasm: ${p}`), oe(p);
          });
        }
        function Et(e, o) {
          var u = Pe;
          return typeof WebAssembly.instantiateStreaming != "function" || ie(u) || de(u) || D || typeof fetch != "function" ? ft(u, e, o) : fetch(u, { credentials: "same-origin" }).then((p) => WebAssembly.instantiateStreaming(p, e).then(o, function(T) {
            return se(`wasm streaming compile failed: ${T}`), se("falling back to ArrayBuffer instantiation"), ft(u, e, o);
          }));
        }
        var De, et = { 799444: (e, o, u, p) => {
          if (typeof s > "u" || !s.bb) return 1;
          if (e = ae(e >>> 0), e.startsWith("./") && (e = e.substring(2)), e = s.bb.get(e), !e) return 2;
          if (o >>>= 0, u >>>= 0, p >>>= 0, o + u > e.byteLength) return 3;
          try {
            return f().set(e.subarray(o, o + u), p >>> 0), 0;
          } catch {
            return 4;
          }
        } };
        function je(e) {
          this.name = "ExitStatus", this.message = `Program terminated with exit(${e})`, this.status = e;
        }
        var ze = (e) => {
          e.terminate(), e.onmessage = () => {
          };
        }, _t = (e) => {
          I.Oa.length == 0 && (dt(), I.Xa(I.Oa[0]));
          var o = I.Oa.pop();
          if (!o) return 6;
          I.Pa.push(o), I.La[e.Na] = o, o.Na = e.Na;
          var u = { cmd: "run", start_routine: e.gb, arg: e.cb, pthread_ptr: e.Na };
          return D && o.unref(), o.postMessage(u, e.mb), 0;
        }, Ie = 0, Tt = (e) => {
          var o = er();
          return e = e(), Pt(o), e;
        }, z = (e, o, ...u) => Tt(() => {
          for (var p = u.length, T = Kt(8 * p), E = T >>> 3, S = 0; S < u.length; S++) {
            var X = u[S];
            c()[E + S >>> 0] = X;
          }
          return Gr(e, 0, p, T, o);
        });
        function lt(e) {
          if (C) return z(0, 1, e);
          L = e, 0 < Ie || (I.hb(), s.onExit?.(e), we = true), M(e, new je(e));
        }
        var ct = (e) => {
          if (L = e, C) throw St(e), "unwind";
          lt(e);
        };
        function k() {
          for (var e = s.numThreads; e--; ) dt();
          Se.unshift(() => {
            Re++, At(() => Ge());
          });
        }
        function dt() {
          var e = W("ort-wasm-threaded.worker.js");
          e = new Worker(e), I.Oa.push(e);
        }
        function At(e) {
          C ? e() : Promise.all(I.Oa.map(I.Xa)).then(e);
        }
        var I = { Oa: [], Pa: [], ab: [], La: {}, Va() {
          C ? (I.receiveObjectTransfer = I.fb, I.threadInitTLS = I.$a, I.setExitStatus = I.Za) : k();
        }, Za: (e) => L = e, pb: ["$terminateWorker"], hb: () => {
          for (var e of I.Pa) ze(e);
          for (e of I.Oa) ze(e);
          I.Oa = [], I.Pa = [], I.La = [];
        }, Ya: (e) => {
          var o = e.Na;
          delete I.La[o], I.Oa.push(e), I.Pa.splice(I.Pa.indexOf(e), 1), e.Na = 0, Zt(o);
        }, fb() {
        }, $a() {
          I.ab.forEach((e) => e());
        }, Xa: (e) => new Promise((o) => {
          e.onmessage = (E) => {
            E = E.data;
            var S = E.cmd;
            if (E.targetThread && E.targetThread != Ct()) {
              var X = I.La[E.targetThread];
              X ? X.postMessage(E, E.transferList) : se(`Internal error! Worker sent a message "${S}" to target pthread ${E.targetThread}, but that thread no longer exists!`);
            } else S === "checkMailbox" ? Mt() : S === "spawnThread" ? _t(E) : S === "cleanupThread" ? I.Ya(I.La[E.thread]) : S === "killThread" ? (E = E.thread, S = I.La[E], delete I.La[E], ze(S), Zt(E), I.Pa.splice(I.Pa.indexOf(S), 1), S.Na = 0) : S === "cancelThread" ? I.La[E.thread].postMessage({ cmd: "cancel" }) : S === "loaded" ? (e.loaded = true, D && !e.Na && e.unref(), o(e)) : S === "alert" ? alert(`Thread ${E.threadId}: ${E.text}`) : E.target === "setimmediate" ? e.postMessage(E) : S === "callHandler" ? s[E.handler](...E.args) : S && se(`worker sent an unknown command ${S}`);
          }, e.onerror = (E) => {
            throw se(`worker sent an error! ${E.filename}:${E.lineno}: ${E.message}`), E;
          }, D && (e.on("message", (E) => e.onmessage({ data: E })), e.on("error", (E) => e.onerror(E)));
          var u = [], p = ["onExit"], T;
          for (T of p) s.hasOwnProperty(T) && u.push(T);
          e.postMessage({ cmd: "load", handlers: u, urlOrBlob: s.mainScriptUrlOrBlob || r, wasmMemory: K, wasmModule: Ae });
        }) };
        s.PThread = I;
        var Ye = (e) => {
          for (; 0 < e.length; ) e.shift()(s);
        };
        s.establishStackSpace = () => {
          var e = Ct(), o = m()[e + 52 >>> 2 >>> 0];
          e = m()[e + 56 >>> 2 >>> 0], Yr(o, o - e), Pt(o);
        };
        function St(e) {
          if (C) return z(1, 0, e);
          ct(e);
        }
        var Be = [], pt;
        s.invokeEntryPoint = (e, o) => {
          Ie = 0;
          var u = Be[e];
          u || (e >= Be.length && (Be.length = e + 1), Be[e] = u = pt.get(e)), e = u(o), 0 < Ie ? I.Za(e) : Qt(e);
        };
        class a {
          constructor(o) {
            this.Ua = o - 24;
          }
          Va(o, u) {
            m()[this.Ua + 16 >>> 2 >>> 0] = 0, m()[this.Ua + 4 >>> 2 >>> 0] = o, m()[this.Ua + 8 >>> 2 >>> 0] = u;
          }
        }
        var l = 0, d = 0;
        function b(e, o, u, p) {
          return C ? z(2, 1, e, o, u, p) : A(e, o, u, p);
        }
        function A(e, o, u, p) {
          if (e >>>= 0, o >>>= 0, u >>>= 0, p >>>= 0, typeof SharedArrayBuffer > "u") return se("Current environment does not support SharedArrayBuffer, pthreads are not available!"), 6;
          var T = [];
          return C && T.length === 0 ? b(e, o, u, p) : (e = { gb: u, Na: e, cb: p, mb: T }, C ? (e.ob = "spawnThread", postMessage(e, T), 0) : _t(e));
        }
        var R = typeof TextDecoder < "u" ? new TextDecoder("utf8") : void 0, N = (e, o, u) => {
          o >>>= 0;
          var p = o + u;
          for (u = o; e[u] && !(u >= p); ) ++u;
          if (16 < u - o && e.buffer && R) return R.decode(e.buffer instanceof SharedArrayBuffer ? e.slice(o, u) : e.subarray(o, u));
          for (p = ""; o < u; ) {
            var T = e[o++];
            if (T & 128) {
              var E = e[o++] & 63;
              if ((T & 224) == 192) p += String.fromCharCode((T & 31) << 6 | E);
              else {
                var S = e[o++] & 63;
                T = (T & 240) == 224 ? (T & 15) << 12 | E << 6 | S : (T & 7) << 18 | E << 12 | S << 6 | e[o++] & 63, 65536 > T ? p += String.fromCharCode(T) : (T -= 65536, p += String.fromCharCode(55296 | T >> 10, 56320 | T & 1023));
              }
            } else p += String.fromCharCode(T);
          }
          return p;
        }, ae = (e, o) => (e >>>= 0) ? N(f(), e, o) : "";
        function Ee(e, o, u) {
          return C ? z(3, 1, e, o, u) : 0;
        }
        function fe(e, o) {
          if (C) return z(4, 1, e, o);
        }
        var le = (e) => {
          for (var o = 0, u = 0; u < e.length; ++u) {
            var p = e.charCodeAt(u);
            127 >= p ? o++ : 2047 >= p ? o += 2 : 55296 <= p && 57343 >= p ? (o += 4, ++u) : o += 3;
          }
          return o;
        }, mt = (e, o, u, p) => {
          if (u >>>= 0, !(0 < p)) return 0;
          var T = u;
          p = u + p - 1;
          for (var E = 0; E < e.length; ++E) {
            var S = e.charCodeAt(E);
            if (55296 <= S && 57343 >= S) {
              var X = e.charCodeAt(++E);
              S = 65536 + ((S & 1023) << 10) | X & 1023;
            }
            if (127 >= S) {
              if (u >= p) break;
              o[u++ >>> 0] = S;
            } else {
              if (2047 >= S) {
                if (u + 1 >= p) break;
                o[u++ >>> 0] = 192 | S >> 6;
              } else {
                if (65535 >= S) {
                  if (u + 2 >= p) break;
                  o[u++ >>> 0] = 224 | S >> 12;
                } else {
                  if (u + 3 >= p) break;
                  o[u++ >>> 0] = 240 | S >> 18, o[u++ >>> 0] = 128 | S >> 12 & 63;
                }
                o[u++ >>> 0] = 128 | S >> 6 & 63;
              }
              o[u++ >>> 0] = 128 | S & 63;
            }
          }
          return o[u >>> 0] = 0, u - T;
        }, He = (e, o, u) => mt(e, f(), o, u);
        function y(e, o) {
          if (C) return z(5, 1, e, o);
        }
        function $(e, o, u) {
          if (C) return z(6, 1, e, o, u);
        }
        function Y(e, o, u) {
          return C ? z(7, 1, e, o, u) : 0;
        }
        function Ue(e, o) {
          if (C) return z(8, 1, e, o);
        }
        function ht(e, o, u) {
          if (C) return z(9, 1, e, o, u);
        }
        function Er(e, o, u, p) {
          if (C) return z(10, 1, e, o, u, p);
        }
        function _r(e, o, u, p) {
          if (C) return z(11, 1, e, o, u, p);
        }
        function Tr(e, o, u, p) {
          if (C) return z(12, 1, e, o, u, p);
        }
        function Ar(e) {
          if (C) return z(13, 1, e);
        }
        function Sr(e, o) {
          if (C) return z(14, 1, e, o);
        }
        function Mr(e, o, u) {
          if (C) return z(15, 1, e, o, u);
        }
        function Yt(e) {
          e >>>= 0, typeof Atomics.nb == "function" && (Atomics.nb(i(), e >>> 2, e).value.then(Mt), e += 128, Atomics.store(i(), e >>> 2, 1));
        }
        s.__emscripten_thread_mailbox_await = Yt;
        var Mt = () => {
          var e = Ct();
          if (e && (Yt(e), e = jr, !we)) try {
            if (e(), !(0 < Ie)) try {
              C ? Qt(L) : ct(L);
            } catch (o) {
              o instanceof je || o == "unwind" || M(1, o);
            }
          } catch (o) {
            o instanceof je || o == "unwind" || M(1, o);
          }
        };
        s.checkMailbox = Mt;
        var qt = [], tt = (e) => e % 4 === 0 && (e % 100 !== 0 || e % 400 === 0), Cr = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], Pr = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
        function xr(e, o, u, p, T, E, S, X) {
          return C ? z(16, 1, e, o, u, p, T, E, S, X) : -52;
        }
        function Rr(e, o, u, p, T, E, S) {
          if (C) return z(17, 1, e, o, u, p, T, E, S);
        }
        var Vt = [], Xt = {}, Dr = () => {
          if (!Jt) {
            var e = { USER: "web_user", LOGNAME: "web_user", PATH: "/", PWD: "/", HOME: "/home/web_user", LANG: (typeof navigator == "object" && navigator.languages && navigator.languages[0] || "C").replace("-", "_") + ".UTF-8", _: O || "./this.program" }, o;
            for (o in Xt) Xt[o] === void 0 ? delete e[o] : e[o] = Xt[o];
            var u = [];
            for (o in e) u.push(`${o}=${e[o]}`);
            Jt = u;
          }
          return Jt;
        }, Jt;
        function Ur(e, o) {
          if (C) return z(18, 1, e, o);
          e >>>= 0, o >>>= 0;
          var u = 0;
          return Dr().forEach((p, T) => {
            var E = o + u;
            for (T = m()[e + 4 * T >>> 2 >>> 0] = E, E = 0; E < p.length; ++E) n()[T++ >>> 0] = p.charCodeAt(E);
            n()[T >>> 0] = 0, u += p.length + 1;
          }), 0;
        }
        function Fr(e, o) {
          if (C) return z(19, 1, e, o);
          e >>>= 0, o >>>= 0;
          var u = Dr();
          m()[e >>> 2 >>> 0] = u.length;
          var p = 0;
          return u.forEach((T) => p += T.length + 1), m()[o >>> 2 >>> 0] = p, 0;
        }
        function Ir(e) {
          return C ? z(20, 1, e) : 52;
        }
        function Br(e, o, u, p) {
          return C ? z(21, 1, e, o, u, p) : 52;
        }
        function Lr(e, o, u, p, T) {
          return C ? z(22, 1, e, o, u, p, T) : 70;
        }
        var ba = [null, [], []];
        function kr(e, o, u, p) {
          if (C) return z(23, 1, e, o, u, p);
          o >>>= 0, u >>>= 0, p >>>= 0;
          for (var T = 0, E = 0; E < u; E++) {
            var S = m()[o >>> 2 >>> 0], X = m()[o + 4 >>> 2 >>> 0];
            o += 8;
            for (var Fe = 0; Fe < X; Fe++) {
              var pe = f()[S + Fe >>> 0], ve = ba[e];
              pe === 0 || pe === 10 ? ((e === 1 ? $e : se)(N(ve, 0)), ve.length = 0) : ve.push(pe);
            }
            T += X;
          }
          return m()[p >>> 2 >>> 0] = T, 0;
        }
        var Nr = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], Wr = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        function va(e) {
          var o = Array(le(e) + 1);
          return mt(e, o, 0, o.length), o;
        }
        var Oa = (e, o) => {
          n().set(e, o >>> 0);
        };
        function Hr(e, o, u, p) {
          function T(w, G, J) {
            for (w = typeof w == "number" ? w.toString() : w || ""; w.length < G; ) w = J[0] + w;
            return w;
          }
          function E(w, G) {
            return T(w, G, "0");
          }
          function S(w, G) {
            function J(Jr) {
              return 0 > Jr ? -1 : 0 < Jr ? 1 : 0;
            }
            var qe;
            return (qe = J(w.getFullYear() - G.getFullYear())) === 0 && (qe = J(w.getMonth() - G.getMonth())) === 0 && (qe = J(w.getDate() - G.getDate())), qe;
          }
          function X(w) {
            switch (w.getDay()) {
              case 0:
                return new Date(w.getFullYear() - 1, 11, 29);
              case 1:
                return w;
              case 2:
                return new Date(w.getFullYear(), 0, 3);
              case 3:
                return new Date(w.getFullYear(), 0, 2);
              case 4:
                return new Date(w.getFullYear(), 0, 1);
              case 5:
                return new Date(w.getFullYear() - 1, 11, 31);
              case 6:
                return new Date(w.getFullYear() - 1, 11, 30);
            }
          }
          function Fe(w) {
            var G = w.Qa;
            for (w = new Date(new Date(w.Ra + 1900, 0, 1).getTime()); 0 < G; ) {
              var J = w.getMonth(), qe = (tt(w.getFullYear()) ? Nr : Wr)[J];
              if (G > qe - w.getDate()) G -= qe - w.getDate() + 1, w.setDate(1), 11 > J ? w.setMonth(J + 1) : (w.setMonth(0), w.setFullYear(w.getFullYear() + 1));
              else {
                w.setDate(w.getDate() + G);
                break;
              }
            }
            return J = new Date(w.getFullYear() + 1, 0, 4), G = X(new Date(w.getFullYear(), 0, 4)), J = X(J), 0 >= S(G, w) ? 0 >= S(J, w) ? w.getFullYear() + 1 : w.getFullYear() : w.getFullYear() - 1;
          }
          e >>>= 0, o >>>= 0, u >>>= 0, p >>>= 0;
          var pe = m()[p + 40 >>> 2 >>> 0];
          p = { kb: i()[p >>> 2 >>> 0], jb: i()[p + 4 >>> 2 >>> 0], Sa: i()[p + 8 >>> 2 >>> 0], Wa: i()[p + 12 >>> 2 >>> 0], Ta: i()[p + 16 >>> 2 >>> 0], Ra: i()[p + 20 >>> 2 >>> 0], Ma: i()[p + 24 >>> 2 >>> 0], Qa: i()[p + 28 >>> 2 >>> 0], qb: i()[p + 32 >>> 2 >>> 0], ib: i()[p + 36 >>> 2 >>> 0], lb: pe ? ae(pe) : "" }, u = ae(u), pe = { "%c": "%a %b %d %H:%M:%S %Y", "%D": "%m/%d/%y", "%F": "%Y-%m-%d", "%h": "%b", "%r": "%I:%M:%S %p", "%R": "%H:%M", "%T": "%H:%M:%S", "%x": "%m/%d/%y", "%X": "%H:%M:%S", "%Ec": "%c", "%EC": "%C", "%Ex": "%m/%d/%y", "%EX": "%H:%M:%S", "%Ey": "%y", "%EY": "%Y", "%Od": "%d", "%Oe": "%e", "%OH": "%H", "%OI": "%I", "%Om": "%m", "%OM": "%M", "%OS": "%S", "%Ou": "%u", "%OU": "%U", "%OV": "%V", "%Ow": "%w", "%OW": "%W", "%Oy": "%y" };
          for (var ve in pe) u = u.replace(new RegExp(ve, "g"), pe[ve]);
          var Vr = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" "), Xr = "January February March April May June July August September October November December".split(" ");
          pe = { "%a": (w) => Vr[w.Ma].substring(0, 3), "%A": (w) => Vr[w.Ma], "%b": (w) => Xr[w.Ta].substring(0, 3), "%B": (w) => Xr[w.Ta], "%C": (w) => E((w.Ra + 1900) / 100 | 0, 2), "%d": (w) => E(w.Wa, 2), "%e": (w) => T(w.Wa, 2, " "), "%g": (w) => Fe(w).toString().substring(2), "%G": Fe, "%H": (w) => E(w.Sa, 2), "%I": (w) => (w = w.Sa, w == 0 ? w = 12 : 12 < w && (w -= 12), E(w, 2)), "%j": (w) => {
            for (var G = 0, J = 0; J <= w.Ta - 1; G += (tt(w.Ra + 1900) ? Nr : Wr)[J++]) ;
            return E(w.Wa + G, 3);
          }, "%m": (w) => E(w.Ta + 1, 2), "%M": (w) => E(w.jb, 2), "%n": () => `
`, "%p": (w) => 0 <= w.Sa && 12 > w.Sa ? "AM" : "PM", "%S": (w) => E(w.kb, 2), "%t": () => "	", "%u": (w) => w.Ma || 7, "%U": (w) => E(Math.floor((w.Qa + 7 - w.Ma) / 7), 2), "%V": (w) => {
            var G = Math.floor((w.Qa + 7 - (w.Ma + 6) % 7) / 7);
            if (2 >= (w.Ma + 371 - w.Qa - 2) % 7 && G++, G) G == 53 && (J = (w.Ma + 371 - w.Qa) % 7, J == 4 || J == 3 && tt(w.Ra) || (G = 1));
            else {
              G = 52;
              var J = (w.Ma + 7 - w.Qa - 1) % 7;
              (J == 4 || J == 5 && tt(w.Ra % 400 - 1)) && G++;
            }
            return E(G, 2);
          }, "%w": (w) => w.Ma, "%W": (w) => E(Math.floor((w.Qa + 7 - (w.Ma + 6) % 7) / 7), 2), "%y": (w) => (w.Ra + 1900).toString().substring(2), "%Y": (w) => w.Ra + 1900, "%z": (w) => {
            w = w.ib;
            var G = 0 <= w;
            return w = Math.abs(w) / 60, (G ? "+" : "-") + ("0000" + (w / 60 * 100 + w % 60)).slice(-4);
          }, "%Z": (w) => w.lb, "%%": () => "%" }, u = u.replace(/%%/g, "\0\0");
          for (ve in pe) u.includes(ve) && (u = u.replace(new RegExp(ve, "g"), pe[ve](p)));
          return u = u.replace(/\0\0/g, "%"), ve = va(u), ve.length > o ? 0 : (Oa(ve, e), ve.length - 1);
        }
        I.Va();
        var Ea = [lt, St, b, Ee, fe, y, $, Y, Ue, ht, Er, _r, Tr, Ar, Sr, Mr, xr, Rr, Ur, Fr, Ir, Br, Lr, kr], _a = { b: function(e, o, u) {
          throw e >>>= 0, new a(e).Va(o >>> 0, u >>> 0), l = e, d++, l;
        }, L: function(e) {
          $r(e >>> 0, !U, 1, !P, 131072, false), I.$a();
        }, j: function(e) {
          e >>>= 0, C ? postMessage({ cmd: "cleanupThread", thread: e }) : I.Ya(I.La[e]);
        }, H: A, h: Ee, S: fe, D: y, F: $, T: Y, Q: Ue, J: ht, P: Er, n: _r, E: Tr, B: Ar, R: Sr, C: Mr, p: () => 1, z: function(e, o) {
          e >>>= 0, e == o >>> 0 ? setTimeout(Mt) : C ? postMessage({ targetThread: e, cmd: "checkMailbox" }) : (e = I.La[e]) && e.postMessage({ cmd: "checkMailbox" });
        }, I: function(e, o, u, p, T) {
          o >>>= 0, u >>>= 0, qt.length = p, T = T >>> 0 >>> 3;
          for (var E = 0; E < p; E++) qt[E] = c()[T + E >>> 0];
          return e = o ? et[o] : Ea[e], I.eb = u, u = e(...qt), I.eb = 0, u;
        }, K: Yt, o: function(e) {
          D && I.La[e >>> 0].ref();
        }, s: function(e, o, u) {
          e = o + 2097152 >>> 0 < 4194305 - !!e ? (e >>> 0) + 4294967296 * o : NaN, u >>>= 0, e = new Date(1e3 * e), i()[u >>> 2 >>> 0] = e.getUTCSeconds(), i()[u + 4 >>> 2 >>> 0] = e.getUTCMinutes(), i()[u + 8 >>> 2 >>> 0] = e.getUTCHours(), i()[u + 12 >>> 2 >>> 0] = e.getUTCDate(), i()[u + 16 >>> 2 >>> 0] = e.getUTCMonth(), i()[u + 20 >>> 2 >>> 0] = e.getUTCFullYear() - 1900, i()[u + 24 >>> 2 >>> 0] = e.getUTCDay(), e = (e.getTime() - Date.UTC(e.getUTCFullYear(), 0, 1, 0, 0, 0, 0)) / 864e5 | 0, i()[u + 28 >>> 2 >>> 0] = e;
        }, t: function(e, o, u) {
          e = o + 2097152 >>> 0 < 4194305 - !!e ? (e >>> 0) + 4294967296 * o : NaN, u >>>= 0, e = new Date(1e3 * e), i()[u >>> 2 >>> 0] = e.getSeconds(), i()[u + 4 >>> 2 >>> 0] = e.getMinutes(), i()[u + 8 >>> 2 >>> 0] = e.getHours(), i()[u + 12 >>> 2 >>> 0] = e.getDate(), i()[u + 16 >>> 2 >>> 0] = e.getMonth(), i()[u + 20 >>> 2 >>> 0] = e.getFullYear() - 1900, i()[u + 24 >>> 2 >>> 0] = e.getDay(), o = (tt(e.getFullYear()) ? Cr : Pr)[e.getMonth()] + e.getDate() - 1 | 0, i()[u + 28 >>> 2 >>> 0] = o, i()[u + 36 >>> 2 >>> 0] = -(60 * e.getTimezoneOffset()), o = new Date(e.getFullYear(), 6, 1).getTimezoneOffset();
          var p = new Date(e.getFullYear(), 0, 1).getTimezoneOffset();
          e = (o != p && e.getTimezoneOffset() == Math.min(p, o)) | 0, i()[u + 32 >>> 2 >>> 0] = e;
        }, u: function(e) {
          e >>>= 0;
          var o = new Date(i()[e + 20 >>> 2 >>> 0] + 1900, i()[e + 16 >>> 2 >>> 0], i()[e + 12 >>> 2 >>> 0], i()[e + 8 >>> 2 >>> 0], i()[e + 4 >>> 2 >>> 0], i()[e >>> 2 >>> 0], 0), u = i()[e + 32 >>> 2 >>> 0], p = o.getTimezoneOffset(), T = new Date(o.getFullYear(), 6, 1).getTimezoneOffset(), E = new Date(o.getFullYear(), 0, 1).getTimezoneOffset(), S = Math.min(E, T);
          return 0 > u ? i()[e + 32 >>> 2 >>> 0] = +(T != E && S == p) : 0 < u != (S == p) && (T = Math.max(E, T), o.setTime(o.getTime() + 6e4 * ((0 < u ? S : T) - p))), i()[e + 24 >>> 2 >>> 0] = o.getDay(), u = (tt(o.getFullYear()) ? Cr : Pr)[o.getMonth()] + o.getDate() - 1 | 0, i()[e + 28 >>> 2 >>> 0] = u, i()[e >>> 2 >>> 0] = o.getSeconds(), i()[e + 4 >>> 2 >>> 0] = o.getMinutes(), i()[e + 8 >>> 2 >>> 0] = o.getHours(), i()[e + 12 >>> 2 >>> 0] = o.getDate(), i()[e + 16 >>> 2 >>> 0] = o.getMonth(), i()[e + 20 >>> 2 >>> 0] = o.getYear(), e = o.getTime(), e = isNaN(e) ? -1 : e / 1e3, zr((De = e, 1 <= +Math.abs(De) ? 0 < De ? +Math.floor(De / 4294967296) >>> 0 : ~~+Math.ceil((De - +(~~De >>> 0)) / 4294967296) >>> 0 : 0)), e >>> 0;
        }, q: xr, r: Rr, y: function(e, o, u, p) {
          e >>>= 0, o >>>= 0, u >>>= 0, p >>>= 0;
          var T = (/* @__PURE__ */ new Date()).getFullYear(), E = new Date(T, 0, 1), S = new Date(T, 6, 1);
          T = E.getTimezoneOffset();
          var X = S.getTimezoneOffset(), Fe = Math.max(T, X);
          m()[e >>> 2 >>> 0] = 60 * Fe, i()[o >>> 2 >>> 0] = +(T != X), e = (pe) => pe.toLocaleTimeString(void 0, { hour12: false, timeZoneName: "short" }).split(" ")[1], E = e(E), S = e(S), X < T ? (He(E, u, 17), He(S, p, 17)) : (He(E, p, 17), He(S, u, 17));
        }, c: () => {
          oe("");
        }, O: function(e, o, u) {
          e >>>= 0, o >>>= 0, u >>>= 0, Vt.length = 0;
          for (var p; p = f()[o++ >>> 0]; ) {
            var T = p != 105;
            T &= p != 112, u += T && u % 8 ? 4 : 0, Vt.push(p == 112 ? m()[u >>> 2 >>> 0] : p == 105 ? i()[u >>> 2 >>> 0] : c()[u >>> 3 >>> 0]), u += T ? 8 : 4;
          }
          return et[e](...Vt);
        }, k: () => {
        }, i: () => Date.now(), U: () => {
          throw Ie += 1, "unwind";
        }, A: function() {
          return 4294901760;
        }, e: () => performance.timeOrigin + performance.now(), f: () => D ? (In(), nt(Fn)).cpus().length : navigator.hardwareConcurrency, x: function(e) {
          e >>>= 0;
          var o = f().length;
          if (e <= o || 4294901760 < e) return false;
          for (var u = 1; 4 >= u; u *= 2) {
            var p = o * (1 + 0.2 / u);
            p = Math.min(p, e + 100663296);
            var T = Math;
            p = Math.max(e, p);
            e: {
              T = (T.min.call(T, 4294901760, p + (65536 - p % 65536) % 65536) - K.buffer.byteLength + 65535) / 65536;
              try {
                K.grow(T), ne();
                var E = 1;
                break e;
              } catch {
              }
              E = void 0;
            }
            if (E) return true;
          }
          return false;
        }, M: Ur, N: Fr, G: ct, g: Ir, m: Br, v: Lr, l: kr, a: K || s.wasmMemory, w: Hr, d: function(e, o, u, p) {
          return Hr(e >>> 0, o >>> 0, u >>> 0, p >>> 0);
        } }, B = (function() {
          function e(u, p) {
            return B = u.exports, B = Ta(), I.ab.push(B.ya), pt = B.za, Ne.unshift(B.V), Ae = p, Ge(), B;
          }
          var o = { a: _a };
          if (Re++, s.instantiateWasm) try {
            return s.instantiateWasm(o, e);
          } catch (u) {
            se(`Module.instantiateWasm callback failed with error: ${u}`), g(u);
          }
          return Et(o, function(u) {
            e(u.instance, u.module);
          }).catch(g), {};
        })();
        s._OrtInit = (e, o) => (s._OrtInit = B.W)(e, o), s._OrtGetLastError = (e, o) => (s._OrtGetLastError = B.X)(e, o), s._OrtCreateSessionOptions = (e, o, u, p, T, E, S, X, Fe, pe) => (s._OrtCreateSessionOptions = B.Y)(e, o, u, p, T, E, S, X, Fe, pe), s._OrtAppendExecutionProvider = (e, o) => (s._OrtAppendExecutionProvider = B.Z)(e, o), s._OrtAddFreeDimensionOverride = (e, o, u) => (s._OrtAddFreeDimensionOverride = B._)(e, o, u), s._OrtAddSessionConfigEntry = (e, o, u) => (s._OrtAddSessionConfigEntry = B.$)(e, o, u), s._OrtReleaseSessionOptions = (e) => (s._OrtReleaseSessionOptions = B.aa)(e), s._OrtCreateSession = (e, o, u) => (s._OrtCreateSession = B.ba)(e, o, u), s._OrtReleaseSession = (e) => (s._OrtReleaseSession = B.ca)(e), s._OrtGetInputOutputCount = (e, o, u) => (s._OrtGetInputOutputCount = B.da)(e, o, u), s._OrtGetInputName = (e, o) => (s._OrtGetInputName = B.ea)(e, o), s._OrtGetOutputName = (e, o) => (s._OrtGetOutputName = B.fa)(e, o), s._OrtFree = (e) => (s._OrtFree = B.ga)(e), s._OrtCreateTensor = (e, o, u, p, T, E) => (s._OrtCreateTensor = B.ha)(e, o, u, p, T, E), s._OrtGetTensorData = (e, o, u, p, T) => (s._OrtGetTensorData = B.ia)(e, o, u, p, T), s._OrtReleaseTensor = (e) => (s._OrtReleaseTensor = B.ja)(e), s._OrtCreateRunOptions = (e, o, u, p) => (s._OrtCreateRunOptions = B.ka)(e, o, u, p), s._OrtAddRunConfigEntry = (e, o, u) => (s._OrtAddRunConfigEntry = B.la)(e, o, u), s._OrtReleaseRunOptions = (e) => (s._OrtReleaseRunOptions = B.ma)(e), s._OrtCreateBinding = (e) => (s._OrtCreateBinding = B.na)(e), s._OrtBindInput = (e, o, u) => (s._OrtBindInput = B.oa)(e, o, u), s._OrtBindOutput = (e, o, u, p) => (s._OrtBindOutput = B.pa)(e, o, u, p), s._OrtClearBoundOutputs = (e) => (s._OrtClearBoundOutputs = B.qa)(e), s._OrtReleaseBinding = (e) => (s._OrtReleaseBinding = B.ra)(e), s._OrtRunWithBinding = (e, o, u, p, T) => (s._OrtRunWithBinding = B.sa)(e, o, u, p, T), s._OrtRun = (e, o, u, p, T, E, S, X) => (s._OrtRun = B.ta)(e, o, u, p, T, E, S, X), s._OrtEndProfiling = (e) => (s._OrtEndProfiling = B.ua)(e);
        var Ct = s._pthread_self = () => (Ct = s._pthread_self = B.va)();
        s._malloc = (e) => (s._malloc = B.wa)(e), s._free = (e) => (s._free = B.xa)(e), s.__emscripten_tls_init = () => (s.__emscripten_tls_init = B.ya)();
        var $r = s.__emscripten_thread_init = (e, o, u, p, T, E) => ($r = s.__emscripten_thread_init = B.Aa)(e, o, u, p, T, E);
        s.__emscripten_thread_crashed = () => (s.__emscripten_thread_crashed = B.Ba)();
        var Gr = (e, o, u, p, T) => (Gr = B.Ca)(e, o, u, p, T), Zt = (e) => (Zt = B.Da)(e), Qt = s.__emscripten_thread_exit = (e) => (Qt = s.__emscripten_thread_exit = B.Ea)(e), jr = () => (jr = B.Fa)(), zr = (e) => (zr = B.Ga)(e), Yr = (e, o) => (Yr = B.Ha)(e, o), Pt = (e) => (Pt = B.Ia)(e), Kt = (e) => (Kt = B.Ja)(e), er = () => (er = B.Ka)();
        function Ta() {
          var e = B;
          e = Object.assign({}, e);
          var o = (p) => () => p() >>> 0, u = (p) => (T) => p(T) >>> 0;
          return e.va = o(e.va), e.wa = u(e.wa), e.emscripten_main_runtime_thread_id = o(e.emscripten_main_runtime_thread_id), e.Ja = u(e.Ja), e.Ka = o(e.Ka), e;
        }
        s.wasmMemory = K, s.stackSave = () => er(), s.stackRestore = (e) => Pt(e), s.stackAlloc = (e) => Kt(e), s.keepRuntimeAlive = () => 0 < Ie, s.UTF8ToString = ae, s.stringToUTF8 = He, s.lengthBytesUTF8 = le, s.ExitStatus = je, s.PThread = I;
        var xt;
        be = function e() {
          xt || qr(), xt || (be = e);
        };
        function qr() {
          if (!(0 < Re)) if (C) h(s), C || Ye(Ne), startWorker(s);
          else {
            if (s.preRun) for (typeof s.preRun == "function" && (s.preRun = [s.preRun]); s.preRun.length; ) Se.unshift(s.preRun.shift());
            Ye(Se), 0 < Re || xt || (xt = true, s.calledRun = true, we || (C || Ye(Ne), h(s), C || Ye(Me)));
          }
        }
        return qr(), _;
      };