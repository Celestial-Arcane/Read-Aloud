/* Real-download test for the three US English High Piper voices (Chromium, production shim + worker + pinned Hugging Face revision).
 * Headless, no audible output: "speaking" is the engine's state, not by-ear proof. Linux only, other platforms untested.
 * Needs RA_CHROME; RA_PUPPETEER_CORE optional; RA_VOICES optional (comma list of ids). Downloads about 350 MB. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT_DIR=path.resolve(__dirname,"..");
const CHROME=process.env.RA_CHROME; if(!CHROME||!fs.existsSync(CHROME)){console.error("Set RA_CHROME"); process.exit(2);}
const OUT=process.env.RA_OUT||path.join(os.tmpdir(),"readaloud-test-out"); fs.mkdirSync(OUT,{recursive:true});
const FIXTURE=path.join(OUT,"long.txt"); fs.writeFileSync(FIXTURE,["The harbour festival begins on Friday evening.","Vendors will sell fresh bread and roasted nuts near the old clock tower.","A brass band plays at seven, and the lanterns are lit at dusk.","Children can join a short parade along the water, led by two tall puppets.","Volunteers hand out maps at the north gate, where the road is closed to cars.","If it rains, the music moves into the covered market hall nearby.","The last boat leaves at ten, and the street clears soon after midnight.","Please keep to the marked paths and take your rubbish home with you.","Local shops stay open late for the weekend and offer small discounts.","Everyone is welcome, and entry to the main square is free of charge."].join(" "));
const REV="5ec43b186ef915a195d3ddbcfd9916e76c503c3f";
const ALL={"en_US-ljspeech-high":{name:"Piper LJSpeech",size:114199011,jsize:4970,sha:"5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a"},"en_US-ryan-high":{name:"Piper Ryan",size:120786792,jsize:4166,sha:"b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca"},"en_US-lessac-high":{name:"Piper Lessac",size:113895201,jsize:4883,sha:"4cabf7c3a638017137f34a1516522032d4fe3f38228a843cc9b764ddcbcd9e09"}};
const IDS=(process.env.RA_VOICES||Object.keys(ALL).join(",")).split(",");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fail=0; const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m); if(!c) fail++;};
(async()=>{
 const dst=fs.mkdtempSync("/tmp/ra-hv-ext-"); for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"]) fs.cpSync(path.join(EXT_DIR,i),path.join(dst,i),{recursive:true});
 const UD=fs.mkdtempSync("/tmp/ra-hv-prof-"); let srv=null;
 let slow=false; const reqs=[];
 /* Local TLS proxy standing in for huggingface.co / hf.co (the browser is pointed at it): forwards to the real host, records every URL, can return zeros of a given size (tamper) and can throttle (slow). */
 const startProxy=(tamper)=>new Promise(r=>{ srv=require("node:https").createServer({key:fs.readFileSync("/tmp/k.pem"),cert:fs.readFileSync("/tmp/c.pem")},(q,res)=>{ const host=q.headers.host||"huggingface.co"; reqs.push("https://"+host+q.url); const n=tamper&&tamper(q.url); if(n){res.writeHead(200,{"content-length":n}); res.end(Buffer.alloc(n)); return;}
   const hh={...q.headers}; delete hh["accept-encoding"]; const up=require("node:https").request({host:host.replace(/:\d+$/,""),path:q.url,method:q.method,headers:hh},u=>{ const h={...u.headers}; res.writeHead(u.statusCode,h); if(slow){ u.on("data",c=>{ u.pause(); res.write(c); setTimeout(()=>u.resume(),40); }); u.on("end",()=>res.end()); } else u.pipe(res); }); up.on("error",()=>{try{res.destroy();}catch(e){}}); res.on("close",()=>up.destroy()); q.pipe(up); }).listen(8443,"127.0.0.1",r); });
 const launch=async(block,useMock)=>{ reqs.length=0;
  const args=["--no-sandbox","--disable-gpu","--autoplay-policy=no-user-gesture-required","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+UD];
  if(useMock) args.push("--ignore-certificate-errors","--host-resolver-rules=MAP huggingface.co 127.0.0.1:8443, MAP *.huggingface.co 127.0.0.1:8443, MAP *.hf.co 127.0.0.1:8443");
  else if(block) args.push("--host-resolver-rules=MAP huggingface.co 127.0.0.1:9, MAP *.huggingface.co 127.0.0.1:9, MAP *.hf.co 127.0.0.1:9");
  const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args,protocolTimeout:300000});
  browser.on("targetcreated",async t=>{ if(t.type()==="worker"){ try{const s=await t.createCDPSession(); await s.send("Network.enable"); s.on("Network.requestWillBeSent",r=>{ if(/huggingface|hf\.co/.test(r.request.url)) hf.push(r.request.url); });
 }catch(e){} } });
  const sw=await browser.waitForTarget(t=>t.type()==="service_worker",{timeout:15000}); const id=new URL(sw.url()).host;
  const pg=await browser.newPage(); await pg.setViewport({width:+(process.env.RA_W||390),height:+(process.env.RA_H||640)});
  await pg.goto(`chrome-extension://${id}/reader/reader.html`);
  await (await pg.$("#file-input")).uploadFile(FIXTURE);
  await pg.waitForFunction(()=>/^Loaded/.test(document.getElementById("progress").textContent),{timeout:30000});
  await pg.select("#language","en"); await sleep(1200); return {browser,pg};
 };
 const pick=(pg,name)=>pg.evaluate(n=>{const v=document.getElementById("voice"); v.selectedIndex=[...v.options].findIndex(o=>o.textContent.indexOf(n+" (")===0); v.dispatchEvent(new Event("change")); return v.selectedOptions[0]&&v.selectedOptions[0].textContent;},name);
 const note=pg=>pg.evaluate(()=>{const n=document.getElementById("piper-note"); return n&&!n.hidden?n.textContent:"";});
 const btn=(pg,i)=>pg.evaluate(i=>document.getElementById("piper-note").querySelectorAll("button")[i].click(),i);
 const opfs=pg=>pg.evaluate(async()=>{try{const h=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper");const o={};for await(const [n,f] of h.entries()){o[n]=(await f.getFile()).size}return o}catch(e){return {}}});
 const sha=(pg,n)=>pg.evaluate(async n=>{const h=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper"); const f=await (await h.getFileHandle(n)).getFile(); const d=await crypto.subtle.digest("SHA-256",await f.arrayBuffer()); return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("");},n);
 const savedVoice=pg=>pg.evaluate(async()=>{const st=await new Promise(r=>chrome.storage.local.get(null,r)); return JSON.stringify(st).slice(0,300);});
 for(const id of IDS){ const V=ALL[id]; console.log("== "+id);
  // M. download mismatch (json replaced by zeros of the right size): rejected, nothing saved
  await startProxy(u=>/\.onnx\.json/.test(u)&&u.includes(id)?V.jsize:0);
  let {browser,pg}=await launch(false,true); let sel=await pick(pg,V.name); await sleep(500); let n0=await note(pg);
  chk(/not downloaded yet/.test(n0)&&/Nothing was fetched/.test(n0)&&new RegExp("about "+Math.round(V.size/1e6)+" MB").test(n0)&&reqs.length===0,id+" pre-download note shows size and nothing-was-fetched, no request: "+n0.slice(0,120));
  await btn(pg,0); await sleep(15000); let n1=await note(pg); let f1=await opfs(pg);
  chk(/checksum|stopped|could not|failed/i.test(n1)&&!f1[id+".onnx"]&&!f1[id+".onnx.json"],id+" json mismatch rejected, nothing saved ("+n1.slice(0,110)+") files="+JSON.stringify(f1));
  await browser.close(); await new Promise(r=>srv.close(r));
  // C. cancel then retry (throttled so the cancel lands mid-download)
  slow=true; await startProxy(null); ({browser,pg}=await launch(false,true)); await pick(pg,V.name); await sleep(500); await btn(pg,0);
  await pg.waitForFunction(()=>/Downloading .*\.\.\. [0-9.]+ of/.test(document.getElementById("piper-note").textContent),{timeout:60000});
  await sleep(2000); const mid=await note(pg); await btn(pg,1); await sleep(3000); let nc=await note(pg); let fc=await opfs(pg); let selc=await pg.evaluate(()=>document.getElementById("voice").selectedOptions[0].textContent);
  chk(!fc[id+".onnx"]&&(/^Piper/.test(selc)||selc==="Choose a voice")&&!/online/.test(selc)&&/Downloading/.test(mid),id+" cancel mid-download: no model file kept, no voice silently substituted (selection: "+selc+"); mid: "+mid.slice(0,60)+" | after: "+nc.slice(0,70)+" | "+JSON.stringify(fc));
  slow=false; await sleep(500); await pick(pg,V.name); await sleep(1500);
  let t0=Date.now(); await btn(pg,0); try{ await pg.waitForFunction(()=>/is loaded/.test(document.getElementById("piper-note").textContent),{timeout:200000}); chk(true,id+" retry after cancel downloads and loads ("+Math.round((Date.now()-t0)/1000)+" s)"); }catch(e){ chk(false,id+" retry load: "+(await note(pg)).slice(0,120)); }
  let f2=await opfs(pg); chk(f2[id+".onnx"]===V.size&&f2[id+".onnx.json"]===ALL[id].jsize,id+" stored sizes match pinned: "+JSON.stringify(f2));
  chk((await sha(pg,id+".onnx"))===V.sha,id+" stored model sha256 equals the pinned value");
  chk(reqs.length>0&&reqs.filter(u=>/^https:\/\/huggingface\.co\//.test(u)).every(u=>u.includes(REV))&&reqs.some(u=>/resolve\/[0-9a-f]{40}\/.*\.onnx$/.test(u)),id+" every Hugging Face request used the pinned revision ("+reqs.length+" requests)");
  console.log("  info requests:",JSON.stringify(reqs.map(u=>u.replace(/\?.*/,"").slice(0,150))));
  // long reading: all 10 sentences in order
  await pg.click("#play-toggle"); let seen=[],last=-1,tL=Date.now(),gaps=[],t1=Date.now(),lastT=Date.now();
  while(Date.now()-t1<300000){ const i=await pg.evaluate(()=>[...document.querySelectorAll("#text-view .sentence")].findIndex(e=>e.classList.contains("speaking"))); if(i!==last&&i>=0){ if(i===4){ await sleep(400); const g=await pg.evaluate(()=>{const c=document.getElementById("controls").getBoundingClientRect().bottom; const a=document.querySelector("#text-view .sentence.speaking").getBoundingClientRect(); return {ctlBottom:Math.round(c),top:Math.round(a.top),bottom:Math.round(a.bottom),vh:innerHeight};}); chk(g.top>=g.ctlBottom-1&&g.bottom<=g.vh,id+" active sentence 4 visible below the sticky controls while Piper plays: "+JSON.stringify(g)); await pg.screenshot({path:OUT+"/"+id+"-playing-"+(process.env.RA_W||390)+".png"}); } if(last>=0) gaps.push(Date.now()-lastT); lastT=Date.now(); seen.push(i); last=i; } if(last>=9&&!(await pg.evaluate(()=>speechSynthesis.speaking))) break; await sleep(250); }
  chk(seen.join(",")==="0,1,2,3,4,5,6,7,8,9",id+" long read reached every sentence in order ("+seen.join(",")+"), "+Math.round((Date.now()-t1)/1000)+" s, per-sentence ms "+gaps.join("/"));
  await pg.click("#stop").catch(()=>{}); await browser.close(); await new Promise(r=>srv.close(r));
  // P. persistence + offline cache
  ({browser,pg}=await launch(true)); await pick(pg,V.name); await sleep(2500); let np=await note(pg);
  chk(/is stored in this extension/.test(np)&&reqs.length===0,id+" after restart, network blocked: stored copy recognised by size+sha, no request: "+np.slice(0,90));
  await pg.click("#play-toggle"); try{ await pg.waitForFunction(()=>speechSynthesis.speaking,{timeout:90000}); chk(true,id+" speaks offline from the stored copy (headless, not by ear)"); }catch(e){ chk(false,id+" offline speak: "+(await note(pg)).slice(0,100)); }
  chk(reqs.length===0,id+" offline play made no Hugging Face request");
  await browser.close();
  // X. corrupted stored copy of the right size: refused, not refetched
  ({browser,pg}=await launch(true));
  await pg.evaluate(async(n,sz)=>{const h=await (await navigator.storage.getDirectory()).getDirectoryHandle("piper"); const fh=await h.getFileHandle(n); const w=await fh.createWritable(); const b=new Uint8Array(1048576); let left=sz; while(left>0){const k=Math.min(left,b.length); await w.write(b.subarray(0,k)); left-=k;} await w.close();},id+".onnx",V.size);
  await browser.close(); ({browser,pg}=await launch(true)); await pick(pg,V.name); await sleep(4000); let nx=await note(pg);
  chk(/does not match the expected file/.test(nx)&&reqs.length===0,id+" same-size zero-filled copy refused, no refetch: "+nx.slice(0,110));
  await pg.click("#play-toggle"); await sleep(4000); chk(!(await pg.evaluate(()=>speechSynthesis.speaking))&&reqs.length===0,id+" Play with corrupted copy does not speak and fetches nothing");
  await browser.close(); fs.rmSync(UD,{recursive:true,force:true}); fs.mkdirSync(UD,{recursive:true});
 }
 console.log(fail?"HIGH VOICES E2E FAIL ("+fail+")":"HIGH VOICES E2E PASS"); process.exit(fail?1:0);
})().catch(e=>{console.error("ERR",e&&e.stack||e); process.exit(3);});
