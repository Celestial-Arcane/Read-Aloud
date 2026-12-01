/* Piper default/offer policy integration test (Chromium, REAL production piper/shim.js + worker, real Alba model download
 * on the explicit step; headless, no audible output). Not a mock-speech test for the Piper path. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
/* Needs: RA_CHROME = path to a Chromium/Chrome executable (required); RA_PUPPETEER_CORE = path to a puppeteer-core install (default: "puppeteer-core" from node_modules). Run on Linux only; uses /tmp; other platforms untested. */
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,"..");
const CHROME=process.env.RA_CHROME; if(!CHROME||!fs.existsSync(CHROME)){console.error("Set RA_CHROME to a Chromium/Chrome executable path."); process.exit(2);}
const OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out"); fs.mkdirSync(OUT,{recursive:true}); const FIXTURE=path.join(OUT,"fixture.txt"); fs.writeFileSync(FIXTURE,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives.\n\nChildren can join the lantern parade at dusk.\n");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const EDGE_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0";
let fail=0; const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m); if(!c) fail++;};
(async()=>{
 const dst=fs.mkdtempSync("/tmp/ra-pp-ext-"); for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"]) fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const UD=fs.mkdtempSync("/tmp/ra-pp-prof-");
 let hf=[];
 const launch=async(opts={})=>{
  const args=["--no-sandbox","--disable-gpu","--autoplay-policy=no-user-gesture-required","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+UD];
  if(opts.block) args.push("--host-resolver-rules=MAP huggingface.co 127.0.0.1:9, MAP *.huggingface.co 127.0.0.1:9, MAP *.hf.co 127.0.0.1:9");
  const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args}); hf=[];
  browser.on("targetcreated",async t=>{ if(t.type()==="worker"){ try{const s=await t.createCDPSession(); await s.send("Network.enable"); s.on("Network.requestWillBeSent",r=>{ if(/huggingface|hf\.co/.test(r.request.url)) hf.push(r.request.url); });}catch(e){} }});
  const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000}); const id=new URL(sw.url()).host;
  const pg=await browser.newPage(); await pg.setViewport({width:900,height:900}); if(opts.ua) await pg.setUserAgent(opts.ua);
  pg.on("request",r=>{ if(/huggingface|hf\.co/.test(r.url())) hf.push(r.url()); });
  await pg.goto(`chrome-extension://${id}/reader/reader.html`);
  await (await pg.$("#file-input")).uploadFile(FIXTURE);
  await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:30000});
  await pg.select("#language",opts.lang||"en"); await sleep(1200);
  return {browser,pg};
 };
 const S=pg=>pg.evaluate(async()=>{const sel=document.getElementById("voice"); const r=document.getElementById("voice-reco"); const n=document.getElementById("piper-note");
   const st=await new Promise(res=>chrome.storage.local.get(null,res)); return {voice:sel.selectedOptions[0]&&sel.selectedOptions[0].textContent, offer:!!(r&&r.style.display==="flex"&&!r.hidden), note:n&&!n.hidden?n.querySelector("span").textContent.slice(0,90):null, progress:document.getElementById("progress").textContent.slice(0,90), savedPiper:JSON.stringify(st).includes("piper:")};});
 const pickP=pg=>pg.evaluate(()=>{const v=document.getElementById("voice"); v.selectedIndex=[...v.options].findIndex(o=>/^Piper/.test(o.textContent)); v.dispatchEvent(new Event("change"));});
 const noteBtn=(pg,i)=>pg.evaluate(i=>document.getElementById("piper-note").querySelectorAll("button")[i].click(),i);
 const opfs=pg=>pg.evaluate(async()=>{try{const h=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper");const o={};for await(const [n,f] of h.entries()){o[n]=(await f.getFile()).size}return o}catch(e){return {}}});
 // P1 fresh profile, not downloaded
 let {browser,pg}=await launch(); let s=await S(pg);
 chk(s.offer&&!/^Piper/.test(s.voice),"P1 not downloaded: offer shown, Piper NOT selected ("+s.voice+")"); chk(hf.length===0,"P1 no huggingface request on load");
 await pg.screenshot({path:OUT+"/policy-1-not-downloaded-offer.png"});
 await pickP(pg); await sleep(500); await pg.click("#play-toggle"); await sleep(2500); s=await S(pg);
 chk(/not downloaded/.test(s.note||"")&&hf.length===0&&!/Downloading/.test(s.note||""),"P1 Play on Piper without a model: says not downloaded, nothing fetched: "+s.note+" | "+s.progress);
 await pg.screenshot({path:OUT+"/policy-2-play-without-model.png"});
 // P2 explicit download then cancel
 await noteBtn(pg,0); await pg.waitForFunction(()=>/Downloading Piper Alba\.\.\. [0-9.]+ of/.test(document.getElementById("piper-note").textContent),{timeout:40000}); chk(hf.length>0,"P2 download starts only after Download now (requests: "+hf.length+")");
 await noteBtn(pg,1); await sleep(1500); s=await S(pg); let o=await opfs(pg);
 chk(!o["en_GB-alba-medium.onnx"]||o["en_GB-alba-medium.onnx"]!==63221984,"P2 cancel leaves no complete model: "+JSON.stringify(o)); chk(/cancelled/i.test(s.note||""),"P2 cancel message: "+s.note);
 let n0=hf.length; await sleep(2500); chk(hf.length===n0,"P2 no further requests after cancel");
 // P3 explicit download completes, play
 await pickP(pg); await sleep(400); await noteBtn(pg,0); await pg.waitForFunction(()=>/is loaded/.test(document.getElementById("piper-note").textContent),{timeout:170000});
 o=await opfs(pg); chk(o["en_GB-alba-medium.onnx"]===63221984&&o["en_GB-alba-medium.onnx.json"]===6295,"P3 downloaded, expected sizes "+JSON.stringify(o));
 await pg.click("#play-toggle"); try{await pg.waitForFunction(()=>speechSynthesis.speaking,{timeout:40000}); chk(true,"P3 Piper speaks after explicit download (headless, not by ear)");}catch(e){chk(false,"P3 speak");}
 await pg.click("#stop"); await sleep(500); s=await S(pg); chk(s.savedPiper,"P3 manual choice saved (user picked Piper)");
 await browser.close();
 // P4 reload, saved manual choice, HF blocked
 ({browser,pg}=await launch({block:true})); s=await S(pg); chk(/^Piper/.test(s.voice)&&!s.offer,"P4 saved Piper choice kept, no offer ("+s.voice+")");
 // forget saved voice, keep OPFS
 await pg.evaluate(()=>new Promise(r=>chrome.storage.local.clear(r))); await browser.close();
 // P5 stored, nothing saved: default Piper, no network
 ({browser,pg}=await launch({block:true})); s=await S(pg);
 chk(/^Piper/.test(s.voice)&&!s.offer&&!s.savedPiper,"P5 downloaded + no saved choice: Piper is the default, not saved as manual ("+s.voice+", savedPiper="+s.savedPiper+")"); chk(hf.length===0,"P5 no network on load");
 await pg.screenshot({path:OUT+"/policy-3-downloaded-default.png"});
 await pg.click("#play-toggle"); try{await pg.waitForFunction(()=>speechSynthesis.speaking,{timeout:40000}); chk(true,"P5 default Piper speaks from storage");}catch(e){chk(false,"P5 speak");}
 chk(hf.length===0,"P5 no huggingface request while speaking"); await pg.click("#stop"); await sleep(500);
 // Edge UA: no default, no offer, Piper still selectable
 let pe=await browser.newPage(); await browser.close();
 ({browser,pg}=await launch({block:true,ua:EDGE_UA})); s=await S(pg); chk(!/^Piper/.test(s.voice)&&!s.offer,"P6 Edge UA: no Piper default, no offer ("+s.voice+")");
 chk(await pg.evaluate(()=>[...document.getElementById("voice").options].some(o=>/^Piper/.test(o.textContent))),"P6 Piper still listed for manual choice in Edge");
 await browser.close();
 // P7 evicted (model removed) / corrupt (wrong size), HF blocked
 for(const mode of ["evicted","corrupt"]){
  ({browser,pg}=await launch({block:true}));
  await pg.evaluate(async(mode)=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper"); if(mode==="evicted"){await d.removeEntry("en_GB-alba-medium.onnx");} else {const h=await d.getFileHandle("en_GB-alba-medium.onnx",{create:true}); const a=await h.createWritable(); await a.write(new Uint8Array(1000)); await a.close();}},mode);
  await browser.close();
  ({browser,pg}=await launch({block:true})); s=await S(pg);
  chk(!/^Piper/.test(s.voice)&&s.offer&&hf.length===0,"P7 "+mode+": not auto-selected, offer shown, no fetch ("+s.voice+")");
  await pickP(pg); await sleep(1200); if(mode==="corrupt"){ s=await S(pg); chk(/does not match the expected file/.test(s.note||"")&&!/is stored/.test(s.note||""),"P7b wrong-size copy: note says it does not match, not \"is stored\": "+s.note); }
  await pg.click("#play-toggle"); await sleep(2500); s=await S(pg);
  chk(/not downloaded/.test(s.note||"")&&hf.length===0&&!/Downloading/.test(s.note||""),"P7 "+mode+": Play says not downloaded, no automatic refetch: "+s.note);
  if(mode==="corrupt") await pg.screenshot({path:OUT+"/policy-4-corrupt-no-refetch.png"});
  await browser.close();
 }
 // P8 valid size, invalid content (zeros): the worker must not refetch; report what the user sees
 ({browser,pg}=await launch({block:true}));
 const w=await pg.evaluate(async()=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper"); const h=await d.getFileHandle("en_GB-alba-medium.onnx",{create:true}); const a=await h.createWritable(); const b=new Uint8Array(1048576); for(let i=0;i<60;i++) await a.write(b); await a.write(new Uint8Array(63221984-60*1048576)); await a.close(); return (await h.getFile()).size;}); await browser.close();
 ({browser,pg}=await launch({block:true})); let s8=await S(pg); chk(w===63221984,"P8 zero-filled file of the expected size written ("+w+")");
 await pickP(pg); await sleep(500); await pg.click("#play-toggle");
 for(let i=0;i<20;i++){ await sleep(2000); s8=await S(pg); if(/stopped/i.test(s8.progress+(s8.note||""))) break; }
 const o8=await opfs(pg); console.log("  info P8 after Play:",JSON.stringify({note:s8.note,progress:s8.progress,files:o8}));
 chk(hf.length===0,"P8 valid-size invalid model: no huggingface request ("+hf.length+")"); chk(/stopped|not downloaded/i.test(s8.progress+" "+(s8.note||"")),"P8 failure is shown to the user");
 await browser.close();
 // P9 English (United States): the US LJSpeech voice is offered (owner decision Dec 1), Alba still listed, nothing selected or fetched
 ({browser,pg}=await launch({block:true,lang:"en-US"})); let s9=await S(pg);
 const t9=await pg.evaluate(()=>{const r=document.getElementById("voice-reco"); const v=document.getElementById("voice"); return {text:r?r.textContent:"", listedA:[...v.options].some(o=>/^Piper Alba/.test(o.textContent)), listedL:[...v.options].some(o=>/^Piper LJSpeech/.test(o.textContent))};});
 chk(s9.offer&&!/^Piper/.test(s9.voice),"P9 en-US: offer shown, Piper NOT selected ("+s9.voice+")");
 chk(/Piper LJSpeech/.test(t9.text)&&!/British English/.test(t9.text)&&/Download now/.test(t9.text),"P9 en-US: offer is the US LJSpeech voice with no British label, nothing downloads until Download now");
 chk(t9.listedA&&t9.listedL,"P9 en-US: Piper Alba and Piper LJSpeech are both listed in the voice menu"); chk(hf.length===0,"P9 en-US: no huggingface request ("+hf.length+")");
 await pg.screenshot({path:OUT+"/policy-9-en-US-ljspeech-offer.png"});
 await pickP(pg); await sleep(500); await pg.click("#play-toggle"); await sleep(2500); s9=await S(pg);
 chk(/not downloaded/.test(s9.note||"")&&hf.length===0,"P9 en-US: Play without a model says not downloaded, nothing fetched");
 await browser.close();
 console.log(fail?"PIPER POLICY E2E FAIL":"PIPER POLICY E2E PASS"); process.exit(fail?1:0);
})().catch(e=>{console.log("FAIL",e.stack||e.message);process.exit(1)});
