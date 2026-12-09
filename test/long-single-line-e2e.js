/* A single unpunctuated line of 2 million characters starts reading quickly (Chromium headless). */
const fs=require("node:fs"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{const dst=fs.mkdtempSync("/tmp/ra-ls-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT,i),path.join(dst,i),{recursive:true});
 const file=path.join(dst,"line.txt");fs.writeFileSync(file,"word ".repeat(400000));
 const b=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--load-extension="+dst,"--disable-extensions-except="+dst]});
 const sw=await b.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const p=await b.newPage();await p.evaluateOnNewDocument(()=>{window.__spoken=[];const S=window.speechSynthesis;const U=function(t){this.text=t};window.SpeechSynthesisUtterance=U;
  const v={name:"Fake",lang:"en-US",localService:true,voiceURI:"fake",default:true};S.getVoices=()=>[v];S.speak=(u)=>{window.__spoken.push(u.text);setTimeout(()=>{u.onstart&&u.onstart({});},5);setTimeout(()=>{u.onend&&u.onend({});},300)};S.cancel=()=>{};S.pause=()=>{};S.resume=()=>{};});
 await p.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(500);await (await p.$("#file-input")).uploadFile(file);
 await p.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:60000});
 const t0=Date.now();await p.evaluate(()=>document.getElementById("play-toggle").click());await p.waitForFunction(()=>window.__spoken.length>=1,{timeout:30000});const ms=Date.now()-t0;
 chk(ms<3000,"Play on a 2,000,000-character single line starts speaking in "+ms+" ms (limit 3000; about 9400 before the fix)");
 chk(await p.evaluate(()=>document.querySelectorAll("#text-view .sentence.long").length===1),"the long sentence is laid out as a block");
 await b.close();console.log(fail?"LONG LINE FAIL":"LONG LINE PASS");process.exit(fail?1:0);})().catch(e=>{console.log("FAIL",e);process.exit(1)});
