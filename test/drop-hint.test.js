/* Unapplied candidate test: a file dropped outside the zone shows a hint; a drop inside does not. */
const fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(process.argv[2]||'reader/reader.js','utf8');
const a=src.indexOf('window.addEventListener("drop"'),b=src.indexOf('dropZone.addEventListener("drop"');
assert(a>0&&b>a);
let h,msgs=[];const inside={};
const dropZone={contains:t=>t===inside};
const isFileDrag=e=>e.files;
const showFileMsg=(t,k)=>msgs.push([t,k]);
new Function('window','dropZone','isFileDrag','showFileMsg',src.slice(a,b))({addEventListener:(_,f)=>{h=f}},dropZone,isFileDrag,showFileMsg);
let prevented=0;const mk=(t,files)=>({target:t,files,preventDefault(){prevented++}});
h(mk({},true));assert.strictEqual(msgs.length,1);assert.strictEqual(prevented,1);assert.match(msgs[0][0],/Drop the file inside/);
h(mk(inside,true));assert.strictEqual(msgs.length,1);assert.strictEqual(prevented,2);
h(mk({},false));assert.strictEqual(msgs.length,1);assert.strictEqual(prevented,2);
console.log('PASS drop-hint (3 cases)');
