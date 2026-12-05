/* Firefox (ESR) Piper policy check: REAL production piper/shim.js + worker, sideloaded, one session.
 * A logging CONNECT proxy counts huggingface requests and can refuse them (flag file). Reload = page reload in the same browser session
 * (OPFS persists), not a browser restart. Headless: speech state is checked, not heard by ear. */
const fs=require("fs"),path=require("path"),net=require("net"),http=require("http"),{spawn,execSync}=require("child_process");
/* Needs: RA_FIREFOX = Firefox (ESR) executable and RA_GECKODRIVER = geckodriver (both required); RA_OUT = screenshot folder; a display or Xvfb on $DISPLAY (default :99). Run on Linux only; uses /tmp; other platforms untested. */
const FIREFOX=process.env.RA_FIREFOX,GD=process.env.RA_GECKODRIVER; if(!FIREFOX||!GD||!fs.existsSync(FIREFOX)||!fs.existsSync(GD)){console.error("Set RA_FIREFOX and RA_GECKODRIVER to existing executables."); process.exit(2);}
const OUT=process.env.RA_OUT||require("node:path").join(require("node:os").tmpdir(),"readaloud-test-out"); fs.mkdirSync(OUT,{recursive:true}); const FIXTURE=require("node:path").join(OUT,"fixture.txt"); fs.writeFileSync(FIXTURE,"The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives.\n\nChildren can join the lantern parade at dusk.\n");
const PORT=4491,UUID="11111111-2222-3333-4444-777777777777",EXT_ID=JSON.parse(require("fs").readFileSync(require("path").resolve(__dirname,"..","manifest.json"),"utf8")).browser_specific_settings.gecko.id;
const EXT_DIR=path.resolve(__dirname,"..");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fail=0; const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m); if(!c) fail++;};
process.on("exit",()=>{try{require("fs").unlinkSync("/tmp/ffpp-block")}catch(e){}});
const BLOCK="/tmp/ffpp-block"; let hf=0;
const proxy=http.createServer((q,r)=>{r.statusCode=403;r.end()}); proxy.on("connect",(req,sock,head)=>{ const [h,p]=req.url.split(":"); const isHF=/huggingface|hf\.co/.test(h); if(isHF) hf++; if(isHF&&fs.existsSync(BLOCK)){ sock.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; } const up=net.connect(+p||443,h,()=>{ sock.write("HTTP/1.1 200 OK\r\n\r\n"); up.write(head); up.pipe(sock); sock.pipe(up); }); up.on("error",()=>sock.destroy()); sock.on("error",()=>up.destroy()); });
(async()=>{
 await new Promise(r=>proxy.listen(0,"127.0.0.1",r)); const pp=proxy.address().port;
 execSync(`rm -rf /tmp/ffpp && mkdir -p /tmp/ffpp/ext && cd ${EXT_DIR} && cp -r shared content popup reader icons vendor piper manifest.json /tmp/ffpp/ext/ && cd /tmp/ffpp/ext && cp ${EXT_DIR}/test/support/opfs-writer.js piper/zz-test-writer.js && zip -qr /tmp/ffpp-ext.zip . && mkdir -p /tmp/ffpp/prof/extensions && cp /tmp/ffpp-ext.zip /tmp/ffpp/prof/extensions/${EXT_ID}.xpi`);
 fs.writeFileSync("/tmp/ffpp/prof/user.js",['user_pref("xpinstall.signatures.required", false);','user_pref("extensions.autoDisableScopes", 0);','user_pref("extensions.enabledScopes", 15);','user_pref("browser.shell.checkDefaultBrowser", false);',`user_pref("extensions.webextensions.uuids", '{"${EXT_ID}":"${UUID}"}');`,'user_pref("network.proxy.type",1);','user_pref("network.proxy.ssl","127.0.0.1");','user_pref("network.proxy.ssl_port",'+pp+');','user_pref("network.proxy.http","127.0.0.1");','user_pref("network.proxy.http_port",'+pp+');','user_pref("network.proxy.allow_hijacking_localhost", false);','user_pref("network.proxy.no_proxies_on","127.0.0.1,localhost");'].join("\n"));
 execSync("cd /tmp/ffpp/prof && rm -f /tmp/ffpp-prof.zip && zip -qr /tmp/ffpp-prof.zip .");
 const prof=fs.readFileSync("/tmp/ffpp-prof.zip").toString("base64"); const BASE=`http://127.0.0.1:${PORT}`;
 const rq=async(m,u,b)=>(await fetch(u,{method:m,headers:{"content-type":"application/json"},body:b?JSON.stringify(b):undefined})).json();
 const g=spawn(GD,["-p",String(PORT)],{stdio:"ignore"}); await sleep(2000);
 const s=await rq("POST",BASE+"/session",{capabilities:{alwaysMatch:{"moz:firefoxOptions":{binary:FIREFOX,profile:prof,args:["-headless",`moz-extension://${UUID}/reader/reader.html`],env:{DISPLAY:process.env.DISPLAY||":99"}}}}}); const SID=s.value.sessionId; if(!SID){console.log(JSON.stringify(s));process.exit(1);}
 const ev=async(body)=>{const r=await rq("POST",`${BASE}/session/${SID}/execute/async`,{script:"const done=arguments[arguments.length-1]; (async()=>{"+body+"})().then(done,e=>done({err:String(e)}))",args:[]}); if(r.value&&r.value.error) throw new Error(r.value.message); return r.value;};
 const until=async(f,ms,l)=>{const t=Date.now(); while(Date.now()-t<ms){let v; try{v=await f();}catch(e){} if(v) return v; await sleep(300);} throw new Error("timeout "+l);};
 const shot=async(n)=>{const r=await rq("GET",`${BASE}/session/${SID}/screenshot`);fs.writeFileSync(OUT+"/"+n+".png",Buffer.from(r.value,"base64"));};
 const state=()=>ev("const sel=document.getElementById('voice'); const r=document.getElementById('voice-reco'); const n=document.getElementById('piper-note'); const st=await new Promise(res=>browser.storage.local.get(null).then(res)); return {voice:sel.selectedOptions[0]&&sel.selectedOptions[0].textContent, offer:!!(r&&r.style.display==='flex'&&!r.hidden), note:n&&!n.hidden?n.querySelector('span').textContent.slice(0,100):null, progress:document.getElementById('progress').textContent.slice(0,80), savedPiper:JSON.stringify(st).includes('piper:'), speaking:speechSynthesis.speaking}");
 const pickP=()=>ev("const v=document.getElementById('voice'); v.selectedIndex=[...v.options].findIndex(o=>/^Piper/.test(o.textContent)); v.dispatchEvent(new Event('change')); return 1");
 const noteBtn=i=>ev("document.getElementById('piper-note').querySelectorAll('button')["+i+"].click(); return 1");
 const opfs=()=>ev("try{const h=await (await navigator.storage.getDirectory()).getDirectoryHandle('piper');const o={};for await(const [n,f] of h.entries()){o[n]=(await f.getFile()).size}return o}catch(e){return {}}");
 const setup=async()=>{ await until(async()=>(await ev("return document.readyState"))==="complete",30000,"load"); await sleep(1500);
   const el=(await rq("POST",`${BASE}/session/${SID}/element`,{using:"css selector",value:"#file-input"})).value; const id=Object.values(el)[0]; await rq("POST",`${BASE}/session/${SID}/element/${id}/value`,{text:FIXTURE});
   await until(async()=>ev("return /^Loaded/.test(document.getElementById('progress').textContent)"),30000,"loaded"); await ev("const l=document.getElementById('language'); l.value='en'; l.dispatchEvent(new Event('change')); return 1"); await sleep(1500); };
 const reload=async()=>{ await rq("POST",`${BASE}/session/${SID}/execute/sync`,{script:"location.reload()",args:[]}); await sleep(1500); await setup(); };
 const play=async()=>{ await ev("document.getElementById('play-toggle').click(); return 1"); };
 const writeFile=async(name,size)=>{const r=await writeFile0(name,size); console.log('  info: writeFile',name,size,'->',JSON.stringify(r)); return r;};
 const writeFile0=(name,size)=>ev("const w=new Worker(browser.runtime.getURL('piper/zz-test-writer.js')); return await new Promise((res,rej)=>{w.onmessage=e=>res(e.data); w.onerror=e=>rej(String(e.message||e.filename||'worker error')); w.postMessage({n:'"+name+"',s:"+size+"})})");

 try{
  fs.writeFileSync(BLOCK,"1"); await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:900,height:900});
  let st=await state(); chk(st.offer&&!/^Piper/.test(st.voice||""),"F1 not downloaded: offer, Piper not selected ("+st.voice+")"); chk(hf===0,"F1 no huggingface request on load");
  await ev("const l=document.getElementById('language'); l.value='en-US'; l.dispatchEvent(new Event('change')); return 1"); await sleep(1500);
  { const t=await ev("const r=document.getElementById('voice-reco'); const v=document.getElementById('voice'); return JSON.stringify({text:r?r.textContent:'',shown:!!(r&&!r.hidden&&r.style.display==='flex'),listed:[...v.options].some(o=>/^Piper Alba/.test(o.textContent)),sel:v.selectedOptions[0]?v.selectedOptions[0].textContent:''})"); const o=JSON.parse(t);
    chk(o.shown&&!/^Piper/.test(o.sel),"F1b en-US: offer shown, Piper not selected ("+o.sel+")"); chk(/Optional: Piper /.test(o.text)&&/Download now/.test(o.text),"F1b en-US: offer names a Piper voice and Download now"); chk(o.listed,"F1b en-US: Piper Alba listed in the voice menu"); chk(hf===0,"F1b en-US: no huggingface request"); await shot("ff-policy-0-en-US-british-offer");
    await ev("const l=document.getElementById('language'); l.value='en'; l.dispatchEvent(new Event('change')); return 1"); await sleep(1500); }
  await shot("ff-policy-1-not-downloaded-offer");
  await pickP(); await sleep(500); await play(); await sleep(2500); st=await state(); chk(/not downloaded/.test(st.note||"")&&hf===0,"F2 Play on Piper without model: not downloaded note, 0 requests ("+hf+")");
  fs.unlinkSync(BLOCK); let h0=hf; await noteBtn(0); await until(async()=>ev("return /Downloading Piper Alba\\.\\.\\. [0-9.]+ of/.test(document.getElementById('piper-note').textContent)"),60000,"dl"); chk(hf>h0,"F3 download requests start only after Download now ("+(hf-h0)+")");
  await noteBtn(1); await sleep(2000); let o=await opfs(); chk(o["en_GB-alba-medium.onnx"]!==63221984,"F3 cancel leaves no complete model "+JSON.stringify(o)); h0=hf; await sleep(3000); chk(hf===h0,"F3 no requests after cancel");
  { await pickP(); await sleep(500); await noteBtn(0); await until(async()=>ev("return /is loaded/.test(document.getElementById('piper-note').textContent)"),170000,"loaded"); } o=await opfs(); chk(o["en_GB-alba-medium.onnx"]===63221984,"F4 model in storage, expected size "+JSON.stringify(o));
  await play(); try{await until(async()=>ev("return speechSynthesis.speaking"),40000,"speak"); chk(true,"F4 Piper speaking after explicit download (headless)");}catch(e){chk(false,"F4 speak");} await ev("document.getElementById('stop').click(); return 1"); await sleep(500);
  fs.writeFileSync(BLOCK,"1"); h0=hf; await reload(); st=await state(); chk(/^Piper/.test(st.voice||"")&&!st.offer,"F5 reload: saved manual Piper choice kept ("+st.voice+")");
  await ev("await new Promise(r=>browser.storage.local.clear().then(r)); return 1"); await reload(); st=await state(); chk(/^Piper/.test(st.voice||"")&&!st.offer&&!st.savedPiper,"F6 cached model, nothing saved: Piper is the default, not saved ("+st.voice+")");
  await shot("ff-policy-2-downloaded-default"); await play(); try{await until(async()=>ev("return speechSynthesis.speaking"),40000,"speak"); chk(!/Choose a voice from the list/.test((await state()).progress),"F6 Play is not blocked by a 'Choose a voice' message"); chk(true,"F6 default Piper speaks from storage");}catch(e){chk(false,"F6 speak"); console.log("  info F6 state:",JSON.stringify(await state()));} await ev("document.getElementById('stop').click(); return 1"); chk(hf===h0,"F6 zero huggingface connection attempts on reload+play ("+(hf-h0)+")");
  // evicted
  await ev("await new Promise(r=>browser.storage.local.clear().then(r)); const d=await (await navigator.storage.getDirectory()).getDirectoryHandle('piper'); await d.removeEntry('en_GB-alba-medium.onnx'); return 1"); h0=hf; await reload(); st=await state(); chk(!/^Piper/.test(st.voice||"")&&st.offer,"F7 evicted: no default, offer shown ("+st.voice+")");
  await pickP(); await sleep(500); await play(); await sleep(2500); st=await state(); chk(/not downloaded/.test(st.note||"")&&hf===h0,"F7 evicted: Play says not downloaded, no fetch attempt ("+(hf-h0)+")");
  // wrong size
  await writeFile("en_GB-alba-medium.onnx",1000); await ev("await new Promise(r=>browser.storage.local.clear().then(r)); return 1"); await reload(); st=await state(); chk(!/^Piper/.test(st.voice||"")&&st.offer,"F8 wrong-size file: no default, offer ("+st.voice+")");
  await pickP(); await sleep(1200); st=await state(); chk(/does not match the expected file/.test(st.note||"")&&!/is stored/.test(st.note||""),"F8b wrong-size copy: note says it does not match, not stored ("+st.note+")"); await play(); await sleep(2500); st=await state(); chk(/not downloaded/.test(st.note||"")&&hf===h0,"F8 wrong size: Play, no fetch attempt");
  await shot("ff-policy-3-wrong-size-no-refetch");
  // valid size, invalid content
  await writeFile("en_GB-alba-medium.onnx",63221984); console.log("  info: after writing valid-size file:",JSON.stringify(await opfs())); await ev("await new Promise(r=>browser.storage.local.clear().then(r)); return 1"); await reload(); st=await state(); const sel=st.voice;
  await pickP(); await sleep(500); await play(); try{ await until(async()=>/stopped|Could not/i.test(((await state()).progress||'')+' '+((await state()).note||'')),50000,'invalid model failure'); }catch(e){ console.log('  info: no failure shown within 50 s'); } st=await state(); o=await opfs();
  console.log("  info: valid-size invalid model ->default:",sel,"| after Play:",JSON.stringify({note:st.note,progress:st.progress,speaking:st.speaking}),"| files",JSON.stringify(o));
  chk(hf===h0,"F9 valid-size invalid model: no fetch attempt after Play ("+(hf-h0)+")"); chk(!st.speaking&&/stopped|not downloaded|Could not/i.test((st.note||"")+" "+st.progress),"F9 invalid model: playback does not start and the failure is shown");
 }catch(e){ console.log("FAIL",e.stack||e.message); fail++; }
 await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log("hf CONNECT attempts total",hf); console.log(fail?"FIREFOX PIPER POLICY FAIL":"FIREFOX PIPER POLICY PASS"); process.exit(fail?1:0);
})();
