/* Offer stays on screen through voice-list refreshes (Chromium, headless, no audio). Fires the reader's voiceschanged handler 12 times 120 ms apart while a
 * requestAnimationFrame sampler records, every frame: offer displayed, child count, identity of the "Not now" button. Counts frames where the offer was shown
 * before and is blank or hidden, and button replacements. RA_EXT_DIR picks the tree (default: this one). Screenshots: before, during, after at 390x700. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(process.env.RA_EXT_DIR||path.join(__dirname,"..")),CHROME=process.env.RA_CHROME,OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out");fs.mkdirSync(OUT,{recursive:true});
const TAG=process.env.RA_TAG||"cur";const sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{
 const dst=fs.mkdtempSync("/tmp/ra-or-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const fix=path.join(OUT,"or.txt");fs.writeFileSync(fix,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives. Children can join the lantern parade at dusk.");
 const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-or-p-")]});
 const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const pg=await browser.newPage();await pg.setViewport({width:390,height:700});await pg.goto(`chrome-extension://${id}/reader/reader.html`);
 await (await pg.$("#file-input")).uploadFile(fix);await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:20000});
 await pg.waitForFunction(()=>{const r=document.getElementById("voice-reco");return r&&r.style.display==="flex"&&!r.hidden&&r.querySelectorAll("button").length===2;},{timeout:15000});
 await sleep(800);
 const shot=async n=>{const f=path.join(OUT,`or-${TAG}-${n}.png`);await pg.screenshot({path:f});const b=fs.readFileSync(f);return b.readUInt32BE(16)+"x"+b.readUInt32BE(20);};
 console.log("  info before screenshot",await shot("before"),"innerWidth",await pg.evaluate(()=>innerWidth));
 await pg.evaluate(()=>{window.__fr=[];window.__stop=false;let ids=new WeakMap(),n=0;const idOf=e=>{if(!e)return 0;if(!ids.has(e))ids.set(e,++n);return ids.get(e);};const tick=()=>{const r=document.getElementById("voice-reco");const rb=r?r.getBoundingClientRect():null;window.__fr.push({shown:!!(r&&getComputedStyle(r).display!=="none"&&!r.hidden&&rb.height>0),kids:r?r.children.length:-1,no:idOf(r&&r.querySelector("button:last-child")),h:rb?Math.round(rb.height):0});if(!window.__stop)requestAnimationFrame(tick);};requestAnimationFrame(tick);});
 let mid=null;for(let i=0;i<12;i++){await pg.evaluate(()=>{const s=window.speechSynthesis;if(s.onvoiceschanged)s.onvoiceschanged(new Event("voiceschanged"));});await sleep(120);if(i===5&&!mid)mid=await shot("during");}
 await sleep(600);await pg.evaluate(()=>{window.__stop=true;});await sleep(100);
 const fr=await pg.evaluate(()=>window.__fr);const after=await shot("after");console.log("  info during/after screenshot",mid,after,"frames sampled",fr.length);
 const firstShown=fr.findIndex(f=>f.shown&&f.kids===3);const post=fr.slice(Math.max(0,firstShown));
 const blank=post.filter(f=>!f.shown||f.kids!==3).length;const ids=new Set(post.map(f=>f.no));
 console.log("  info frames not showing the full offer:",blank,"of",post.length,"; distinct Not-now button nodes:",ids.size,"; min offer height",Math.min(...post.map(f=>f.h)));
 chk(fr.length>50,"sampler ran ("+fr.length+" frames)");
 chk(blank===0,"offer showed all 3 parts in every sampled frame ("+blank+" blank frames)");
 chk(ids.size===1,"same Not now button node throughout ("+ids.size+" nodes)");
 await browser.close();console.log(fail?"OFFER REFRESH FAIL":"OFFER REFRESH PASS");process.exit(fail?1:0);
})().catch(e=>{console.log("ERR",e.message);process.exit(1);});
