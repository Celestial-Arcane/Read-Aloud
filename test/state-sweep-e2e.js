/* State sweep (Chromium, headless, real viewports 390x700 and 320x568, no audio, no Piper download): idle, loaded, long sentence, Arabic RTL,
 * settings open, collapsed player, Piper offer. Asserts scrollWidth<=innerWidth and records innerWidth, screenshot size and any clipped control.
 * Screenshots go to RA_OUT. This is a layout check of listed states only, not a claim about every screen. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,".."), CHROME=process.env.RA_CHROME, OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out"); fs.mkdirSync(OUT,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let fail=0; const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m); if(!c) fail++;};
(async()=>{
 const dst=fs.mkdtempSync("/tmp/ra-ss-ext-"); for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"]) fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const short=path.join(OUT,"ss-short.txt"); fs.writeFileSync(short,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives. Children can join the lantern parade at dusk.");
 const long=path.join(OUT,"ss-long.txt"); fs.writeFileSync(long,"Supercalifragilisticexpialidocious"+" word".repeat(80)+", and then, "+"another clause ".repeat(25)+"https://example.com/a/very/long/path/that/has/no/spaces/at/all/"+"x".repeat(120)+". Done.");
 const ar=path.join(OUT,"ss-ar.txt"); fs.writeFileSync(ar,"\u0628\u062f\u0623 \u0627\u0644\u0645\u0647\u0631\u062c\u0627\u0646 \u0645\u0633\u0627\u0621 \u0627\u0644\u062c\u0645\u0639\u0629. \u0633\u064a\u0628\u064a\u0639 \u0627\u0644\u0628\u0627\u0626\u0639\u0648\u0646 \u0627\u0644\u062e\u0628\u0632 \u0648\u0627\u0644\u0632\u064a\u062a\u0648\u0646.");
 const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-cn-prof-")]});
 const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000}); const id=new URL(sw.url()).host;
 const rows=[];
 for(const [w,h] of [[390,700],[320,568]]){
  const pg=await browser.newPage(); await pg.setViewport({width:w,height:h}); await pg.goto(`chrome-extension://${id}/reader/reader.html`); await sleep(1200);
  const snap=async(name)=>{ await sleep(400); const g=await pg.evaluate(()=>{const bad=[]; for(const e of document.querySelectorAll("button,select,input:not([type=file]),#progress")){const r=e.getBoundingClientRect(); if(r.width&&r.height&&e.offsetParent!==null&&(r.right>innerWidth+1||r.left<-1)) bad.push(e.id||e.tagName);} return {iw:innerWidth,sw:document.documentElement.scrollWidth,bw:document.body.scrollWidth,bad};});
   const f=path.join(OUT,`ss-${name}-${w}.png`); await pg.screenshot({path:f}); const f2=path.join(OUT,`ssfull-${name}-${w}.png`); await pg.screenshot({path:f2,fullPage:true}); const b=fs.readFileSync(f2); const pw=b.readUInt32BE(16),ph=b.readUInt32BE(20);
   chk(g.sw<=g.iw&&g.bw<=g.iw&&!g.bad.length,`${name} @${w}: innerWidth ${g.iw}, scrollWidth ${g.sw}, body ${g.bw}, full-page png ${pw}x${ph}, clipped: ${g.bad.join(",")||"none"}`); };
  const load=async(f)=>{ await (await pg.$("#file-input")).uploadFile(f); await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:30000}); await sleep(600); };
  await snap("idle");
  await load(short); await snap("loaded");
  await pg.click("#toggle-settings").catch(()=>{}); await snap("settings-open"); await pg.click("#toggle-settings").catch(()=>{});
  await pg.select("#language","en"); await sleep(1200);
  await pg.evaluate(()=>{const v=document.getElementById("voice"); const i=[...v.options].findIndex(o=>/^Piper/.test(o.textContent)); if(i>=0){v.selectedIndex=i; v.dispatchEvent(new Event("change"));}}); await sleep(2500); await snap("piper-offer");
  await pg.evaluate(()=>{const v=document.getElementById("voice"); const i=[...v.options].findIndex(o=>!/^Piper/.test(o.textContent)&&o.value!==""); if(i>=0){v.selectedIndex=i; v.dispatchEvent(new Event("change"));}}); await sleep(800);
  await load(long); await snap("long-sentence");
  await load(ar); await snap("arabic-rtl");
  await pg.click("#toggle-collapse"); await snap("collapsed");
  await pg.close();
 }
 await browser.close(); console.log(fail?"STATE SWEEP FAIL":"STATE SWEEP PASS"); process.exit(fail?1:0);
})();
