/* Unapplied candidate test: popup Pause/Resume/Stop disabled state by engine state. */
const fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(process.argv[2]||'popup/popup.js','utf8');
const a=src.indexOf('function showTransport'),b=src.indexOf('showTransport("idle");');
assert(a>0&&b>a);
const els={pause:{},resume:{},stop:{}};
const document={getElementById:id=>els[id]};
const showTransport=new Function('document',src.slice(a,b)+'return showTransport;')(document);
const st=s=>(showTransport(s),[els.pause.disabled,els.resume.disabled,els.stop.disabled].join());
assert.strictEqual(st('idle'),'true,true,true');
assert.strictEqual(st('speaking'),'false,true,false');
assert.strictEqual(st('paused'),'true,false,false');
assert.strictEqual(st(undefined),'true,true,true');
assert(/showTransport\("speaking"\)/.test(src)&&/showTransport\(st\.state\)/.test(src)&&/msg\.type === "STOP"/.test(src));
console.log('PASS transport-state (4 states + 3 wiring checks)');
