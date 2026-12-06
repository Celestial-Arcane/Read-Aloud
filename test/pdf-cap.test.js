/* Unapplied candidate test: PDFs over 100 MiB are refused with a message; smaller PDFs pass. */
const fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(process.argv[2]||'reader/reader.js','utf8');
const a=src.indexOf('const MAX_TEXT_BYTES'),b=src.indexOf('/* ---------- Rendering');
assert(a>0&&b>a);
const body=src.slice(a,b).replace(/const fileMsg[\s\S]*?\n}\n/,'');
const f=new Function('document','shortName','RAText',body+';return checkFile;');
const checkFile=f({getElementById:()=>null},n=>n,{sniffUnsupported:()=>null});
(async()=>{
 const pdf=(size,name='a.pdf')=>({name,size,type:'application/pdf',slice:()=>({arrayBuffer:async()=>new ArrayBuffer(8)})});
 assert.strictEqual(await checkFile(pdf(99*1048576)),'');
 assert.match(await checkFile(pdf(101*1048576)),/over the 100 MiB limit for PDF/);
 assert.strictEqual(await checkFile({name:'t.txt',size:5*1048576,type:'text/plain',slice:pdf(1).slice}),'');
 assert.match(await checkFile({name:'t.txt',size:11*1048576,type:'text/plain',slice:pdf(1).slice}),/10 MiB limit/);
 console.log('PASS pdf-cap (4 cases)');
})().catch(e=>{console.error(e);process.exit(1)});
