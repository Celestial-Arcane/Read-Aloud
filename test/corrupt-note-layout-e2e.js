/* Layout of the Piper note when a stored copy is refused (zero-filled model of the pinned size), Chromium, at 390 and 320 px, headless, no audio.
 * Checks: text block above the buttons, no horizontal overflow, all three buttons visible and inside the note. Screenshots go to RA_OUT. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,".."), CHROME=process.env.RA_CHROME, OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out"); fs.mkdirSync(OUT,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let fail=0; const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m); if(!c) fail++;};
(async()=>{
 const dst=fs.mkdtempSync("/tmp/ra-cn-ext-"); for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"]) fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const fix=path.join(OUT,"fixture.txt"); fs.writeFileSync(fix,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives. Children can join the lantern parade at dusk.");
 const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-cn-prof-")]});
 const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000}); const id=new URL(sw.url()).host;
 for(const [w,h] of [[390,700],[320,568]]){
  const pg=await browser.newPage(); await pg.setViewport({width:w,height:h}); await pg.goto(`chrome-extension://${id}/reader/reader.html`);
  await pg.evaluate(async()=>{ const d=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper",{create:true}); for(const [n,s] of [["en_US-ryan-high.onnx",120786792],["en_US-ryan-high.onnx.json",4166]]){ const f=await (await d.getFileHandle(n,{create:true})).createWritable(); await f.truncate(s); await f.close(); } });
  await pg.reload(); await sleep(1500);
  await (await pg.$("#file-input")).uploadFile(fix); await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:30000});
  await pg.select("#language","en"); await sleep(1200);
  await pg.evaluate(()=>{const v=document.getElementById("voice"); v.selectedIndex=[...v.options].findIndex(o=>o.textContent.indexOf("Piper Ryan (")===0); v.dispatchEvent(new Event("change"));}); await sleep(9000);
  const g=await pg.evaluate(()=>{const n=document.getElementById("piper-note"), r=n.getBoundingClientRect(); const t=n.querySelector("span").getBoundingClientRect(); const bs=[...n.querySelectorAll("button")].filter(b=>!b.hidden).map(b=>{const q=b.getBoundingClientRect(); return {t:b.textContent,l:Math.round(q.left),r:Math.round(q.right),top:Math.round(q.top),b:Math.round(q.bottom)};}); return {text:n.textContent.slice(0,60),note:{l:Math.round(r.left),r:Math.round(r.right),top:Math.round(r.top),b:Math.round(r.bottom)},textBottom:Math.round(t.bottom),bs,sw:document.documentElement.scrollWidth,vw:innerWidth};});
  console.log("  info",w,JSON.stringify(g));
  chk(/does not match/.test(g.text)||/does not match/.test(await pg.evaluate(()=>document.getElementById("piper-note").textContent)),w+" px: the refused-copy note is shown");
  chk(g.sw<=g.vw,w+" px: no horizontal overflow ("+g.sw+" <= "+g.vw+")");
  chk(g.bs.map(b=>b.t).join("|")==="Download now|Not now|Remove downloaded voice"&&g.bs.every(b=>b.l>=g.note.l&&b.r<=g.note.r&&b.top>=g.textBottom-1&&b.b<=g.note.b+1),w+" px: three buttons inside the note, all below the text block");
  await pg.screenshot({path:path.join(OUT,"corrupt-note-"+w+".png")}); await pg.close();
 }
 await browser.close(); console.log(fail?"CORRUPT NOTE LAYOUT FAIL":"CORRUPT NOTE LAYOUT PASS"); process.exit(fail?1:0);
})();
