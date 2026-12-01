/* Measurable (not perceived) old-vs-new split comparison with real Piper Alba in Chromium. RA_SPLIT=space|clause. Same extension path and profile for
 * both modes (the voice downloads once into RA_PROF). 1-CPU sandbox timing is not representative of real PCs; headless, nothing is heard.
 * Needs RA_CHROME; RA_PUPPETEER_CORE optional. Prints one JSON line per run. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,"..");
const MODE=process.env.RA_SPLIT||"clause";
const PROF=process.env.RA_PROF||"/tmp/ra-timing-prof", DST="/tmp/ra-timing-ext";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const TXT=["The meeting opened quietly.","When the committee met on Tuesday to review the proposal, which had been revised twice since the autumn, several members raised concerns about the budget, the timeline and the lack of independent review; the chair, however, insisted that the schedule could not slip, because the funding would expire at the end of the month and nobody wanted to start again from nothing.","The vote followed at noon.","Later the treasurer explained, with some patience, that the reserve fund was smaller than expected, that the auditors had asked for more time, and that the grant, which everyone had counted on, would arrive only after the next quarter had already begun; nobody objected, although several people looked tired by then.","The room emptied slowly."].join("\n\n");
(async()=>{
 fs.rmSync(DST,{recursive:true,force:true}); fs.mkdirSync(DST,{recursive:true});
 for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"]) fs.cpSync(path.join(EXT_DIR,i),path.join(DST,i),{recursive:true});
 const f=path.join(DST,"shared/tts-engine.js"); let s=fs.readFileSync(f,"utf8"); const a='splitLongSentence(sentence, MAX_UTTERANCE, "clause")'; if(!s.includes(a)) throw new Error("call site not found"); fs.writeFileSync(f,s.replace(a,'splitLongSentence(sentence, MAX_UTTERANCE, "'+MODE+'")'));
 const FIX=path.join(os.tmpdir(),"ra-split-timing-"+MODE+"-"+Date.now()+".txt"); fs.writeFileSync(FIX,TXT);
 const browser=await puppeteer.launch({executablePath:process.env.RA_CHROME,headless:"new",protocolTimeout:600000,args:["--no-sandbox","--disable-gpu","--autoplay-policy=no-user-gesture-required","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+DST,"--disable-extensions-except="+DST,"--user-data-dir="+PROF]});
 const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000}); const id=new URL(sw.url()).host;
 const pg=await browser.newPage(); await pg.setViewport({width:900,height:700}); await pg.goto(`chrome-extension://${id}/reader/reader.html`);
 await (await pg.$("#file-input")).uploadFile(FIX); await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:30000});
 await pg.select("#language","en"); await sleep(1200);
 await pg.evaluate(()=>{const v=document.getElementById("voice"); v.selectedIndex=[...v.options].findIndex(o=>o.textContent.indexOf("Piper Alba (")===0); v.dispatchEvent(new Event("change"));}); await sleep(1500);
 const nt=()=>pg.evaluate(()=>{const n=document.getElementById("piper-note"); return n&&!n.hidden?n.textContent:"";});
 if(!/is loaded|is stored/.test(await nt())){ await pg.evaluate(()=>document.getElementById("piper-note").querySelectorAll("button")[0].click()); await pg.waitForFunction(()=>/is loaded/.test(document.getElementById("piper-note").textContent),{timeout:300000}); }
 /* No speak() wrapping (it breaks the shim): poll the reader's "Sentence N of M" progress text and the speaking sentence every 50 ms. */
 const tl=[]; const t1=Date.now(); await pg.click("#play-toggle"); let lastP="";
 while(Date.now()-t1<420000){ const st=await pg.evaluate(()=>({p:document.getElementById("progress").textContent,sp:speechSynthesis.speaking})); if(st.p!==lastP){ lastP=st.p; tl.push([Date.now()-t1,st.p.replace(/\s+/g," ").slice(0,40)]); } if(/idle$/i.test(st.p)&&tl.length>2) break; await sleep(50); }
 await browser.close();
 const m=tl.map(x=>x[1].match(/Sentence (\d+) of (\d+)/)); const total=m.find(x=>x); const first=tl.findIndex(x=>/speaking/.test(x[1]));
 console.log(JSON.stringify({mode:MODE,queueSize:total&&+total[2],startDelayMs:first>=0?tl[first][0]:null,totalMs:tl[tl.length-1][0],timeline:tl}));
})().catch(e=>{console.error("ERR",e.message); process.exit(1);});
