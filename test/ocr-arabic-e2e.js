/* Arabic OCR of the raster fixture scanned-ar.pdf (one 1000x360 JPEG image, no text layer; ground truth read by eye from the image), Chromium headless, real OCR (no mock),
 * 390x700. Reports the recognised text, word-level and character-level similarity to the truth, and the rendered direction. Extraction of text-layer PDFs is separate (sample-arabic.pdf). */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const TRUTH="مرحبا بكم في مهرجان الفوانيس عند الميناء. يبدأ العرض في الساعة السابعة مساء. الدخول مجاني للجميع.";
const norm=s=>s.replace(/[\u064B-\u065F\u0640]/g,"").replace(/\s+/g," ").trim();
function lev(a,b){const m=a.length,n=b.length;let p=Array.from({length:n+1},(_,j)=>j);for(let i=1;i<=m;i++){const c=[i];for(let j=1;j<=n;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c;}return p[n];}
let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{const dst=fs.mkdtempSync("/tmp/ra-oa-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT,i),path.join(dst,i),{recursive:true});
 const b=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-oa-p-")]});
 const sw=await b.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const p=await b.newPage();await p.setViewport({width:390,height:700});await p.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(800);
 const t0=Date.now();await (await p.$("#file-input")).uploadFile(path.join(__dirname,"fixtures/scanned-ar.pdf"));await p.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:110000});const ms=Date.now()-t0;await sleep(500);
 const r=await p.evaluate(()=>{const t=document.getElementById("text-view");return{text:t.textContent,dir:getComputedStyle(t).direction,iw:innerWidth,sw:document.documentElement.scrollWidth,prog:document.getElementById("progress").textContent.slice(0,80)};});
 const got=norm(r.text),want=norm(TRUTH);const d=lev(got,want);const sim=1-d/Math.max(got.length,want.length);
 const gw=new Set(got.split(" ")),ww=want.replace(/[.]/g,"").split(" ");const hit=ww.filter(w=>gw.has(w)||got.includes(w)).length;
 console.log("  info recognised:",got);console.log("  info truth:     ",want);console.log("  info ms",ms,"char edit distance",d,"similarity",sim.toFixed(3),"words found",hit+"/"+ww.length,"dir",r.dir,"innerWidth",r.iw,"scrollWidth",r.sw);
 chk(r.dir==="rtl","OCR text renders rtl");chk(r.sw<=r.iw,"no horizontal overflow");chk(hit>=Math.ceil(ww.length*0.8),`at least 80% of truth words found (${hit}/${ww.length})`);
 await p.screenshot({path:path.join(process.env.RA_OUT||"/tmp","oa-390.png")});await b.close();console.log(fail?"OCR ARABIC FAIL":"OCR ARABIC PASS");process.exit(fail?1:0);})().catch(e=>{console.log("ERR",e.message);process.exit(1);});
