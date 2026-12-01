/* Paragraph direction of the text view (Chromium, headless, no audio). Arabic text: computed direction rtl, wrapped lines end at the right edge;
 * English text: ltr, unchanged; sentence click still starts reading (mock-free state check only: sentence gets class speaking or progress changes).
 * Records innerWidth and screenshot size. 390x700 and 320x568. Screenshots to RA_OUT. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME,OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out");fs.mkdirSync(OUT,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{
 const dst=fs.mkdtempSync("/tmp/ra-ad-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const ar=path.join(OUT,"ad-ar.txt");fs.writeFileSync(ar,"\u0628\u062f\u0623 \u0627\u0644\u0645\u0647\u0631\u062c\u0627\u0646 \u0645\u0633\u0627\u0621 \u0627\u0644\u062c\u0645\u0639\u0629. \u0633\u064a\u0628\u064a\u0639 \u0627\u0644\u0628\u0627\u0626\u0639\u0648\u0646 \u0627\u0644\u062e\u0628\u0632 \u0648\u0627\u0644\u0632\u064a\u062a\u0648\u0646 \u0641\u064a \u0627\u0644\u0633\u0648\u0642 \u0627\u0644\u0642\u062f\u064a\u0645. \u0633\u064a\u0634\u0627\u0631\u0643 \u0627\u0644\u0623\u0637\u0641\u0627\u0644 \u0641\u064a \u0645\u0648\u0643\u0628 \u0627\u0644\u0641\u0648\u0627\u0646\u064a\u0633.");
 const en=path.join(OUT,"ad-en.txt");fs.writeFileSync(en,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives in the old market. Children can join the lantern parade at dusk.");
 const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-ad-p-")]});
 const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 for(const [w,h] of [[390,700],[320,568]]){
  const pg=await browser.newPage();await pg.setViewport({width:w,height:h});await pg.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(1000);
  for(const [name,f,rtl] of [["ar",ar,true],["en",en,false]]){
   await (await pg.$("#file-input")).uploadFile(f);await sleep(1200);await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:20000});await sleep(500);
   const g=await pg.evaluate(()=>{const t=document.getElementById("text-view"),c=getComputedStyle(t),tr=t.getBoundingClientRect(),pad=parseFloat(c.paddingLeft),padR=parseFloat(c.paddingRight);const lines={};const wk=document.createTreeWalker(t,NodeFilter.SHOW_TEXT);let n;while(n=wk.nextNode()){const r=document.createRange();r.selectNodeContents(n);for(const q of r.getClientRects()){if(q.width<4)continue;const k=Math.round(q.top/5);const o=lines[k]||(lines[k]={l:1e9,r:-1e9});o.l=Math.min(o.l,q.left);o.r=Math.max(o.r,q.right);}}
    const L=Object.values(lines);return {iw:innerWidth,sw:document.documentElement.scrollWidth,dir:c.direction,al:c.textAlign,n:L.length,leftMin:Math.round(Math.min(...L.map(x=>x.l))-tr.left-pad),rightMin:Math.round(Math.min(...L.map(x=>tr.right-x.r))-padR),first:{l:Math.round(L[0].l-tr.left-pad),r:Math.round(tr.right-L[0].r-padR)}};});
   console.log("  info",w,name,JSON.stringify(g));
   chk(g.sw<=g.iw,`${name}@${w}: no horizontal overflow (innerWidth ${g.iw}, scrollWidth ${g.sw})`);
   chk(g.dir===(rtl?"rtl":"ltr"),`${name}@${w}: computed direction ${g.dir}`);
   chk(g.n>=2,`${name}@${w}: text wraps over ${g.n} lines`);
   if(rtl) chk(g.rightMin<=2,`ar@${w}: the longest-reaching line starts at the right content edge (gap ${g.rightMin}px)`); else chk(g.leftMin<=2,`en@${w}: lines start at the left content edge (gap ${g.leftMin}px)`);
   await pg.evaluate(()=>document.getElementById("text-view").scrollIntoView()); const fp=path.join(OUT,`ad-${name}-${w}.png`);await pg.screenshot({path:fp});const b=fs.readFileSync(fp);console.log("  info screenshot",b.readUInt32BE(16)+"x"+b.readUInt32BE(20));
   const ps=await pg.evaluate(()=>document.getElementById("progress").textContent);await pg.click("#text-view .sentence:nth-child(2)");await sleep(1500);
   const after=await pg.evaluate(()=>({p:document.getElementById("progress").textContent,sp:!!document.querySelector("#text-view .sentence.speaking"),idx:[...document.querySelectorAll("#text-view .sentence")].findIndex(e=>e.classList.contains("speaking")||e.classList.contains("done"))}));
   console.log("  info after click",JSON.stringify(after));
   chk(after.p!==ps||after.sp,`${name}@${w}: clicking sentence 2 changes reader state (progress text or speaking class); speech state only, nothing heard`);
   await pg.click("#stop").catch(()=>{});await sleep(300);
  }
  await pg.close();
 }
 await browser.close();console.log(fail?"ARABIC DIRECTION FAIL":"ARABIC DIRECTION PASS");process.exit(fail?1:0);
})();
