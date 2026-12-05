/* Unapplied candidate test: Clear saved data needs two clicks. Extracts the handler from popup.js. */
const fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(process.argv[2]||'popup/popup.js','utf8');
const i=src.indexOf('/* Clear saved data asks'),j=src.indexOf('/* Dark mode');
assert(i>0&&j>i);
let handler,cleared=0,status=[];const timers=[];
const btn={innerHTML:'ORIG',set textContent(v){this.innerHTML=v},addEventListener(_,f){handler=f}};
const document={getElementById:()=>btn};
const RAStore={clearAll(cb){cleared++;cb()}};
const setStatus=m=>status.push(m);
new Function('document','RAStore','setStatus','setTimeout','clearTimeout',src.slice(i,j))(document,RAStore,setStatus,(f,t)=>{timers.push(f);return timers.length},()=>{});
handler();assert.strictEqual(cleared,0);assert.match(btn.innerHTML,/again/);
timers[0]();assert.strictEqual(btn.innerHTML,'ORIG');handler();assert.strictEqual(cleared,0);   // timeout disarms
handler();assert.strictEqual(cleared,1);assert.strictEqual(btn.innerHTML,'ORIG');
console.log('PASS clear-confirm (3 cases)');
