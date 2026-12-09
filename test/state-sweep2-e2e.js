/* State sweep part 2 (Chromium headless, real viewports 390x700 and 320x568, no audio). Part A: REAL Piper Alba download over the network (started by Download now,
 * cancelled mid-download): downloading and after-cancel states. Part B: playing with MOCK speech. Asserts scrollWidth<=innerWidth and no clipped controls; records
 * innerWidth and full-page screenshot size; screenshots to RA_OUT. Layout of listed states only. Leaves no complete model (cancelled early); profile is temporary. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME,OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out");fs.mkdirSync(OUT,{recursive:true});
const MOCK=fs.readFileSync(path.join(__dirname,"fixtures/mock-speech.js"),"utf8");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
const fix=path.join(OUT,"ss2.txt");fs.writeFileSync(fix,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives. Children can join the lantern parade at dusk.");
async function snap(pg,name,w){await sleep(400);const g=await pg.evaluate(()=>{const bad=[];for(const e of document.querySelectorAll("button,select,input:not([type=file]),progress,#progress")){const r=e.getBoundingClientRect();if(r.width&&r.height&&e.offsetParent!==null&&(r.right>innerWidth+1||r.left<-1))bad.push(e.id||e.tagName);}return{iw:innerWidth,sw:document.documentElement.scrollWidth,bw:document.body.scrollWidth,bad};});
 const f=path.join(OUT,`ss2-${name}-${w}.png`);await pg.screenshot({path:f,fullPage:true});const b=fs.readFileSync(f);chk(g.sw<=g.iw&&g.bw<=g.iw&&!g.bad.length,`${name} @${w}: innerWidth ${g.iw}, scrollWidth ${g.sw}, body ${g.bw}, full-page png ${b.readUInt32BE(16)}x${b.readUInt32BE(20)}, clipped: ${g.bad.join(",")||"none"}`);}
async function ext(args){const dst=fs.mkdtempSync("/tmp/ra-s2-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-s2-p-"),...args]});
 const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});return{browser,id:new URL(sw.url()).host};}
const btn=(pg,txt)=>pg.evaluate(t=>{const b=[...document.querySelectorAll("#piper-note button,#voice-reco button")].find(x=>!x.hidden&&x.offsetParent!==null&&x.textContent.trim()===t);if(b){b.click();return true}return false},txt);
(async()=>{
 {const {browser,id}=await ext([]);
  for(const [w,h] of [[390,700],[320,568]]){
   const pg=await browser.newPage();await pg.setViewport({width:w,height:h});
   /* Slow the real download (about 1 MB/s) so the Downloading state lasts long enough to check and Cancel always lands mid-download. Without it a fast network finished the voice before the check. */
   {const cdp=await pg.createCDPSession();await cdp.send("Network.enable");await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:50,downloadThroughput:1024*1024,uploadThroughput:-1});}
   await pg.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(1000);
   await (await pg.$("#file-input")).uploadFile(fix);await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:30000});
   await pg.select("#language","en");await sleep(1500);
   chk(await btn(pg,"Choose Piper Alba"),`@${w}: Choose Piper Alba clicked`);await sleep(800);
   chk(await btn(pg,"Download now"),`@${w}: Download now clicked (explicit step)`);
   await pg.waitForFunction(()=>/Downloading Piper Alba\.\.\. [0-9.]+ of/.test(document.getElementById("piper-note").textContent),{timeout:40000}).catch(()=>{});
   await snap(pg,"downloading",w);
   const dl=await pg.evaluate(()=>document.getElementById("piper-note").textContent.slice(0,80));console.log("  info downloading note:",dl);
   chk(/Downloading Piper Alba/.test(dl),`@${w}: downloading state reached`);
   chk(await btn(pg,"Cancel"),`@${w}: Cancel clicked`);await sleep(2000);
   const nt=await pg.evaluate(()=>document.getElementById("piper-note").textContent.slice(0,90));console.log("  info after-cancel note:",nt);
   chk(/cancelled|already finished/i.test(nt),`@${w}: after-cancel note says cancelled (or finished, kept, not used)`);
   await snap(pg,"after-cancel",w);await pg.close();
  }
  await browser.close();}

 {const {browser,id}=await ext([]);
  for(const [w,h] of [[390,700],[320,568]]){
   const pg=await browser.newPage();await pg.setViewport({width:w,height:h});await pg.evaluateOnNewDocument(MOCK);await pg.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(800);
   await (await pg.$("#file-input")).uploadFile(fix);await pg.waitForFunction(()=>document.querySelectorAll("#text-view .sentence").length>=3,{timeout:20000});await sleep(500);
   await pg.click("#play-toggle");await sleep(1500);
   const sp=await pg.evaluate(()=>[...document.querySelectorAll("#text-view .sentence")].findIndex(e=>e.classList.contains("speaking")));chk(sp>=0,`@${w}: playing (mock speech), speaking sentence idx ${sp}`);
   await snap(pg,"playing",w);await pg.click("#stop").catch(()=>{});await pg.close();
  }
  await browser.close();}
 console.log(fail?"STATE SWEEP 2 FAIL":"STATE SWEEP 2 PASS");process.exit(fail?1:0);
})().catch(e=>{console.log("ERR",e.message);process.exit(1);});
