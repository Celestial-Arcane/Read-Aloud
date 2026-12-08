/* The Piper download note names the voice being downloaded, not the voice selected meanwhile (Chromium, throttled real download through a local TLS proxy, Linux). Needs RA_CHROME and /tmp/k.pem,/tmp/c.pem. */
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

 let browser,pg; slow=true; await startProxy(null); ({browser,pg}=await launch(false,true));
 await pick(pg,"Piper LJSpeech"); await sleep(500); await btn(pg,0);
 await pg.waitForFunction(()=>/Downloading .*\.\.\. [0-9.]+ of/.test(document.getElementById("piper-note").textContent),{timeout:60000});
 await sleep(1500); await pick(pg,"Piper Ryan"); await sleep(1200);
 const n1=await note(pg);
 chk(/LJSpeech/.test(n1)&&!/Ryan/.test(n1),"note while downloading LJSpeech, Ryan selected, names LJSpeech ("+n1.slice(0,90)+")");
 const mbOf=(t)=>{const m=/Downloading [^.]*\.\.\. ([0-9.]+) of/.exec(t);return m?parseFloat(m[1]):-1;};
 await sleep(3500); const n2=await note(pg);
 chk(mbOf(n2)>mbOf(n1)&&mbOf(n1)>=0,"download keeps going after the switch ("+mbOf(n1)+" -> "+mbOf(n2)+" MB), note still names LJSpeech: "+/LJSpeech/.test(n2));
 await btn(pg,1).catch(()=>{}); await sleep(1000);
 await browser.close(); await new Promise(r=>srv.close(r)); console.log(fail?"NOTE LABEL FAIL":"NOTE LABEL PASS"); process.exit(fail?1:0);
})().catch(e=>{console.log("FAIL",e);process.exit(1)});
