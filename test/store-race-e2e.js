/* Two extension pages saving at the same time must not lose each other's positions or settings (Chromium, real chrome.storage). */
const fs=require("node:fs"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{const dst=fs.mkdtempSync("/tmp/ra-sr-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT,i),path.join(dst,i),{recursive:true});
 const b=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst]});
 const sw=await b.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const open=async()=>{const p=await b.newPage();await p.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(600);return p};
 const A=await open(),B=await open();
 const run=(p,tag)=>p.evaluate((tag)=>new Promise(res=>{let n=0;const tot=15;for(let i=0;i<tot;i++)RAStore.savePosition("file:"+tag+i+":1",i,()=>{if(++n===tot)res(true)});}),tag);
 await A.evaluate(()=>new Promise(r=>RAStore.clearAll(r)));
 await Promise.all([run(A,"a"),run(B,"b")]);
 await sleep(300);
 const pos=await A.evaluate(()=>new Promise(r=>chrome.storage.local.get("positions",x=>r(x.positions||{}))));
 chk(Object.keys(pos).length===30,"30 concurrent position saves from two pages all kept (got "+Object.keys(pos).length+")");
 let lost=0;
 for(let k=0;k<10;k++){
  await A.evaluate(()=>new Promise(r=>RAStore.clearAll(r)));
  await Promise.all([A.evaluate(()=>new Promise(r=>RAStore.saveSettings({rate:1.5},r))),B.evaluate(()=>new Promise(r=>RAStore.saveSettings({pitch:1.25},r)))]);
  const s=await A.evaluate(()=>new Promise(r=>chrome.storage.local.get("settings",x=>r(x.settings||{}))));
  if(!(s.rate===1.5&&s.pitch===1.25))lost++;
 }
 chk(lost===0,"10 of 10 concurrent settings saves from two pages kept both fields (lost "+lost+")");
 await b.close();console.log(fail?"STORE RACE FAIL":"STORE RACE PASS");process.exit(fail?1:0);})().catch(e=>{console.log("FAIL",e);process.exit(1)});
