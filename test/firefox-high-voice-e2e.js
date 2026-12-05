/* Firefox (ESR) real-download check of ONE new US High voice (default Piper LJSpeech; RA_VOICE=Piper Ryan etc). Based on firefox-piper-policy.js: REAL production piper/shim.js + worker, sideloaded, one session.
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
const VN=process.env.RA_VOICE||"Piper LJSpeech",VID={"Piper LJSpeech":"en_US-ljspeech-high","Piper Ryan":"en_US-ryan-high","Piper Lessac":"en_US-lessac-high"}[VN],SHA={"en_US-ljspeech-high":[114199011,"5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a"],"en_US-ryan-high":[120786792,"b3990d7606e183ec8dbfba70a4607074f162de1a0c412e0180d1ff60bb154eca"],"en_US-lessac-high":[113895201,"4cabf7c3a638017137f34a1516522032d4fe3f38228a843cc9b764ddcbcd9e09"]}[VID];
try{require("fs").unlinkSync("/tmp/ffpp-block")}catch(e){}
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
 const writeFile0=(name,size)=>ev("const w=new Worker(browser.runtime.getURL('piper/zz-test-writer.js')); return await new Promise((res,rej)=>{w.onmessage=e=>res(e.data); w.onerror=e=>rej(String(e.message||e.filename||'worker error')); w.postMessage({n:'"+name+"',s:"+size+"})})");
 const writeFile=async(name,size)=>{const r=await writeFile0(name,size); console.log('  info: writeFile',name,size,'->',JSON.stringify(r)); return r;};

 const pickV=()=>ev("const v=document.getElementById('voice'); v.selectedIndex=[...v.options].findIndex(o=>o.textContent.indexOf('"+VN+" (')===0); v.dispatchEvent(new Event('change')); return v.selectedOptions[0].textContent");
 const note=()=>ev("const n=document.getElementById('piper-note'); return n&&!n.hidden?n.textContent:''");
 const shaOf=()=>ev("const h=await (await navigator.storage.getDirectory()).getDirectoryHandle('piper'); const f=await (await h.getFileHandle('"+VID+".onnx')).getFile(); const d=await crypto.subtle.digest('SHA-256',await f.arrayBuffer()); return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('')");
 try{
  if(process.env.FF_MODE==="refresh"){ /* the Piper offer stays on screen through 12 forced voice-list refreshes (Firefox ESR headless, ~500 px window): per-frame sampler of shown state, child count and Not now node identity */
   await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:+(process.env.FF_W||500),height:+(process.env.FF_H||700)}); await sleep(2500);
   const has=await ev("const r=document.getElementById('voice-reco');return !!(r&&r.style.display==='flex'&&!r.hidden&&r.querySelectorAll('button').length===2)"); chk(has,"FR0 the offer is shown before the refreshes");
   await ev("window.__fr=[];window.__stop=false;var ids=new WeakMap(),n=0;var idOf=function(e){if(!e)return 0;if(!ids.has(e))ids.set(e,++n);return ids.get(e);};var tick=function(){var r=document.getElementById('voice-reco');var rb=r?r.getBoundingClientRect():null;window.__fr.push({shown:!!(r&&getComputedStyle(r).display!=='none'&&!r.hidden&&rb.height>0),kids:r?r.children.length:-1,no:idOf(r&&r.querySelector('button:last-child')),h:rb?Math.round(rb.height):0});if(!window.__stop)requestAnimationFrame(tick);};requestAnimationFrame(tick);return 1");
   for(let k=0;k<12;k++){ await ev("var s=window.speechSynthesis;if(s.onvoiceschanged)s.onvoiceschanged(new Event('voiceschanged'));return 1"); await sleep(120); }
   await sleep(600); await ev("window.__stop=true;return 1"); await sleep(150);
   const fr=JSON.parse(await ev("return JSON.stringify(window.__fr)")); const first=fr.findIndex(f=>f.shown&&f.kids===3); const post=fr.slice(Math.max(0,first)); const blank=post.filter(f=>!f.shown||f.kids!==3).length; const nodes=new Set(post.map(f=>f.no)).size;
   console.log("  info frames",fr.length,"blank",blank,"distinct Not-now nodes",nodes,"innerWidth",await ev("return innerWidth")); await shot("ff-refresh-after");
   chk(fr.length>30,"FR1 sampler ran ("+fr.length+" frames)"); chk(blank===0,"FR2 offer showed all 3 parts in every sampled frame ("+blank+" blank)"); chk(nodes===1,"FR3 same Not now node throughout ("+nodes+")");
   await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log(fail?"FIREFOX REFRESH FAIL":"FIREFOX REFRESH PASS"); process.exit(fail?1:0);
  }
  if(process.env.FF_MODE==="rfw"){ /* Arabic right-click read-from-word in Firefox ESR (window clamps to ~500 px): a REAL WebDriver right-click (pointer button 2); utterance texts are recorded by wrapping speechSynthesis.speak in the page (headless: queue/text checked, not heard) */
   const S=fs.readFileSync(path.join(EXT_DIR,"test","fixtures","sample-ar-long.txt"),"utf8").trim().split(/(?<=\.)\s+/);
   fs.writeFileSync(FIXTURE,S.join(" ")); await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:+(process.env.FF_W||500),height:+(process.env.FF_H||700)}); await sleep(1500);
   await ev("const l=document.getElementById('language'); l.value='en'; l.dispatchEvent(new Event('change')); return 1"); await sleep(1500); await ev("const v=document.getElementById('voice'); const i=[...v.options].findIndex(o=>/espeak|English|en-/i.test(o.textContent)&&!/^Piper/.test(o.textContent)); if(i>0){v.selectedIndex=i; v.dispatchEvent(new Event('change'))} return [...v.options].map(o=>o.textContent).slice(0,6)").then(x=>console.log('  info voices',JSON.stringify(x))); await sleep(800);
   await ev("window.__sp=[]; const o=speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak=function(u){window.__sp.push(u.text); return o(u)}; return 1");
   const si=2,words=S[si].split(" "),at=words[0].length+1,mid=2;
   const pt=await ev("const span=document.querySelectorAll('#text-view .sentence')["+si+"]; span.scrollIntoView({block:'center'}); await new Promise(r=>setTimeout(r,400)); const tn=span.firstChild; const r=document.createRange(); r.setStart(tn,"+(at+mid)+"); r.setEnd(tn,"+(at+mid+1)+"); const b=r.getBoundingClientRect(); return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2),iw:innerWidth,sw:document.documentElement.scrollWidth,dir:getComputedStyle(document.getElementById('text-view')).direction}");
   console.log("  info point",JSON.stringify(pt));
   await rq("POST",`${BASE}/session/${SID}/actions`,{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:0,origin:"viewport",x:pt.x,y:pt.y},{type:"pointerDown",button:2},{type:"pointerUp",button:2}]}]}); await sleep(1500);
   for(let k=0;k<110;k++){ if((await ev("return window.__sp.length"))>=S.length-si) break; await sleep(1000);} const sp=await ev("return window.__sp.slice()"); console.log("  info progress",JSON.stringify(await ev("return [document.getElementById(\"progress\").textContent, document.getElementById(\"voice\").selectedOptions[0]&&document.getElementById(\"voice\").selectedOptions[0].textContent, [...document.getElementById(\"voice\").options].length]"))); console.log("  info spoken",JSON.stringify(sp.slice(0,3))); await shot("ff-rfw-ar");
   chk(pt.dir==="rtl"&&pt.sw<=pt.iw,"FR1 rtl, no horizontal overflow (innerWidth "+pt.iw+", scrollWidth "+pt.sw+")");
   chk(sp[0]===S[si].slice(at),"FR2 real right-click: first utterance starts at the clicked word: "+JSON.stringify(sp[0]));
   const rest=sp.slice(1); chk(rest[0]===S[3]&&rest.slice(0,S.length-si-1).join("|")===S.slice(si+1).join("|"),"FR3 the remaining sentences follow whole, in order (spoken after the first: "+rest.length+", expected "+(S.length-si-1)+"; waited up to 110 s for headless speech to advance)");
   const sk=await ev("const e=document.querySelector('#text-view .sentence .skipped'); return e?e.textContent:null"); chk(sk===S[si].slice(0,at),"FR4 dimmed prefix: "+JSON.stringify(sk));
   await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log(fail?"FIREFOX RFW FAIL":"FIREFOX RFW PASS (headless, not heard)"); process.exit(fail?1:0);
  }
  if(process.env.FF_MODE==="dir"){ /* paragraph direction in Firefox: Arabic document computes rtl and lines hug the right content edge; English document stays ltr (window clamps to ~500 px; computed direction and edges, no audio) */
   const AR="\u0628\u062f\u0623 \u0627\u0644\u0645\u0647\u0631\u062c\u0627\u0646 \u0645\u0633\u0627\u0621 \u0627\u0644\u062c\u0645\u0639\u0629. \u0633\u064a\u0628\u064a\u0639 \u0627\u0644\u0628\u0627\u0626\u0639\u0648\u0646 \u0627\u0644\u062e\u0628\u0632 \u0648\u0627\u0644\u0632\u064a\u062a\u0648\u0646 \u0641\u064a \u0627\u0644\u0633\u0648\u0642 \u0627\u0644\u0642\u062f\u064a\u0645. \u0633\u064a\u0634\u0627\u0631\u0643 \u0627\u0644\u0623\u0637\u0641\u0627\u0644 \u0641\u064a \u0645\u0648\u0643\u0628 \u0627\u0644\u0641\u0648\u0627\u0646\u064a\u0633.";
   const EN="The harbour festival begins on Friday evening. Vendors will sell fresh bread and olives in the old market. Children can join the lantern parade at dusk.";
   fs.writeFileSync(FIXTURE,AR); await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:+(process.env.FF_W||500),height:+(process.env.FF_H||700)}); await sleep(1500);
   const probe=()=>ev("const t=document.getElementById('text-view'),c=getComputedStyle(t),tr=t.getBoundingClientRect(),padL=parseFloat(c.paddingLeft),padR=parseFloat(c.paddingRight),lines={};const wk=document.createTreeWalker(t,NodeFilter.SHOW_TEXT);let n;while(n=wk.nextNode()){const r=document.createRange();r.selectNodeContents(n);for(const q of r.getClientRects()){if(q.width<4)continue;const k=Math.round(q.top/5);const o=lines[k]||(lines[k]={l:1e9,r:-1e9});o.l=Math.min(o.l,q.left);o.r=Math.max(o.r,q.right);}}const L=Object.values(lines);return {iw:innerWidth,sw:document.documentElement.scrollWidth,dir:c.direction,n:L.length,leftGap:Math.round(Math.min(...L.map(x=>x.l))-tr.left-padL),rightGap:Math.round(Math.min(...L.map(x=>tr.right-x.r))-padR)}");
   let a=await probe(); console.log("  info arabic",JSON.stringify(a)); await shot("ff-dir-ar");
   chk(a.dir==="rtl"&&a.rightGap<=2&&a.sw<=a.iw,"FD1 Arabic: computed rtl, lines reach the right content edge (gap "+a.rightGap+" px), no horizontal overflow (innerWidth "+a.iw+", scrollWidth "+a.sw+")");
   fs.writeFileSync(FIXTURE,EN); const el=(await rq("POST",`${BASE}/session/${SID}/element`,{using:"css selector",value:"#file-input"})).value; const fid=Object.values(el)[0]; await rq("POST",`${BASE}/session/${SID}/element/${fid}/value`,{text:FIXTURE}); await sleep(2500);
   a=await probe(); console.log("  info english",JSON.stringify(a)); await shot("ff-dir-en");
   chk(a.dir==="ltr"&&a.leftGap<=2&&a.sw<=a.iw,"FD2 English: computed ltr, lines start at the left content edge (gap "+a.leftGap+" px), no overflow (innerWidth "+a.iw+", scrollWidth "+a.sw+")");
   await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log(fail?"FIREFOX DIR FAIL":"FIREFOX DIR PASS"); process.exit(fail?1:0);
  }
  if(process.env.FF_MODE==="long"){ /* long-sentence reading in Firefox with a new voice: the split path, order and highlight (headless playback state, not heard) */
   fs.copyFileSync(path.join(EXT_DIR,"test","fixtures","sample-longsentence.txt"),FIXTURE);
   await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:+(process.env.FF_W||900),height:+(process.env.FF_H||900)});
   console.log("  info picked:",await pickV()); await sleep(1500); await noteBtn(0);
   await until(async()=>ev("return /is loaded/.test(document.getElementById('piper-note').textContent)"),240000,"loaded");
   const LONGTXT=fs.readFileSync(path.join(EXT_DIR,"test","fixtures","sample-longsentence.txt"),"utf8").split(/\n\n/).map(x=>x.trim())[1];
   const dom=await ev("return [...document.querySelectorAll('#text-view .sentence')].map(e=>e.textContent)");
   chk(dom.length===3&&dom[1].replace(/\s+/g," ").trim()===LONGTXT.replace(/\s+/g," ").trim(),"FL1 three sentences shown, the long one's text unchanged ("+LONGTXT.length+" chars)");
   const t1=Date.now(); await play(); const tl=[]; let lastKey="";
   while(Date.now()-t1<300000){ const st=await ev("const idx=[...document.querySelectorAll('#text-view .sentence')].findIndex(e=>e.classList.contains('speaking')); return {p:document.getElementById('progress').textContent.replace(/\\s+/g,' ').slice(0,40),idx:idx,sp:speechSynthesis.speaking}"); const key=st.p+"|"+st.idx; if(key!==lastKey){ lastKey=key; tl.push([Date.now()-t1,st.p,st.idx]); } if(/idle$/.test(st.p)&&tl.length>2) break; await sleep(100); }
   console.log("  info timeline:",JSON.stringify(tl));
   const nums=tl.map(x=>x[1].match(/Sentence (\d+) of (\d+)/)).filter(Boolean); const total=nums.length?+nums[0][2]:0; const seq=[...new Set(nums.map(m=>+m[1]))];
   chk(total===4&&seq.join(",")==="1,2,3,4","FL2 queue of 4 parts (3 sentences, the long one in 2 parts) read in order: queue size "+total+", parts seen "+seq.join(","));
   const idxs=tl.map(x=>x[2]).filter(v=>v>=0); const uniq=idxs.filter((v,i)=>i===0||v!==idxs[i-1]);
   chk(uniq.join(",")==="0,1,2","FL3 highlight order 0,1,2 (the long sentence stays highlighted for both its parts): "+uniq.join(","));
   chk(tl.length&&/idle$/.test(tl[tl.length-1][1]),"FL4 reading reached idle after the last part ("+Math.round((tl.length?tl[tl.length-1][0]:0)/1000)+" s)");
   await shot("ff-long-reading-"+(process.env.FF_W||900));
   await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log(fail?"FIREFOX LONG FAIL":"FIREFOX LONG PASS"); process.exit(fail?1:0);
  }
  if(process.env.FF_MODE==="corrupt"){ /* a stored copy with the pinned size but wrong content (zeros) must be refused: not used, no download until Download now, then replaced by the verified file */
   await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:+(process.env.FF_W||900),height:+(process.env.FF_H||900)});
   const JS={"en_US-ljspeech-high":4970,"en_US-ryan-high":4166,"en_US-lessac-high":4883}[VID];
   console.log("  info zero-filled model",JSON.stringify(await writeFile(VID+".onnx",SHA[0])),"config",JSON.stringify(await writeFile(VID+".onnx.json",JS)));
   const h0=hf; await reload(); console.log("  info picked:",await pickV()); await sleep(9000);
   const n=await note(); await shot("ff-corrupt-"+(process.env.FF_W||900));
   chk(/does not match the expected file/.test(n)&&!/is stored/.test(n)&&hf===h0,"FX1 zero-filled copy of the pinned size is refused with no request: "+n.slice(0,120));
   await play(); await sleep(4000); const sp=await ev("return speechSynthesis.speaking"); const n2=await note();
   chk(!sp&&hf===h0,"FX2 Play does not use the corrupt copy and makes no download (speaking="+sp+", requests "+h0+" -> "+hf+")");
   await noteBtn(0); await until(async()=>ev("return /is loaded/.test(document.getElementById('piper-note').textContent)"),240000,"loaded");
   chk(hf>h0,"FX3 download only after Download now ("+(hf-h0)+" CONNECTs)");
   const o=await opfs(); chk(o[VID+".onnx"]===SHA[0]&&(await shaOf())===SHA[1],"FX4 the corrupt file was replaced: stored sha256 equals the pinned value "+JSON.stringify(o));
   await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log(fail?"FIREFOX CORRUPT FAIL":"FIREFOX CORRUPT PASS"); process.exit(fail?1:0);
  }
  if(process.env.FF_MODE==="cancel"){ /* cancel mid-download of a new voice: nothing stored, no new request until Download now, no online fallback */
   await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:+(process.env.FF_W||900),height:+(process.env.FF_H||900)}); console.log("  info picked:",await pickV()); await sleep(1500);
   const idleLabels=await ev("return [...document.getElementById('piper-note').querySelectorAll('button')].filter(b=>!b.hidden).map(b=>b.textContent)"); chk(idleLabels.includes("Download now")&&idleLabels.includes("Not now")&&!idleLabels.some(t=>/cancel/i.test(t)),"FC0 before downloading the declining button reads Not now, not Cancel: "+JSON.stringify(idleLabels));
   let h0=hf; await noteBtn(0); await sleep(+(process.env.FF_CANCEL_MS||400)); chk(hf>h0,"FC1 download started after Download now ("+(hf-h0)+" CONNECTs)");
   const mid=await note(); console.log("  info mid-download note:",mid.slice(0,120));
   const labels=await ev("return [...document.getElementById('piper-note').querySelectorAll('button')].map(b=>b.hidden?'':b.textContent)"); console.log("  info buttons:",JSON.stringify(labels));
   const ci=labels.findIndex(t=>/cancel/i.test(t)); chk(ci>=0,"FC2 a Cancel button is shown during the download");
   if(ci>=0) await noteBtn(ci); await sleep(4000); const h1=hf; await sleep(+(process.env.FF_AFTER_MS||8000));
   const n=await note(); await shot("ff-cancel-note-"+(process.env.FF_W||900)+"-"+(process.env.FF_CANCEL_MS||400)); const o=await opfs(); const st=await state(); console.log("  info after cancel:",n.slice(0,140),JSON.stringify(o)); console.log("  info state:",JSON.stringify(st).slice(0,300));
   if(o[VID+".onnx"]){ const shaNow=await shaOf(); console.log("  info stored sha:",shaNow,"pinned:",SHA[1]); const okSha=shaNow===SHA[1]; chk(okSha&&o[VID+".onnx"]===SHA[0]&&/already finished downloading/.test(n)&&/not being used/.test(n),"FC3 late cancel: the complete stored model matches the pinned size and sha256, and the note says it had finished and is not used: "+n.slice(0,110)); } else chk(/Download cancelled/.test(n),"FC3 no stored model file after cancel, note says cancelled: "+JSON.stringify(o));
   chk(hf===h1,"FC4 no new Hugging Face request after cancel (no silent retry): "+h1+" -> "+hf);
   chk(/download/i.test(n)&&!/is loaded/.test(n),"FC5 note does not say loaded: "+n.slice(0,80));
   await play(); await sleep(4000); const sp=await ev("return speechSynthesis.speaking"); const n2=await note(); chk(hf===h1,"FC6 pressing Play after cancel makes no download request ("+h1+" -> "+hf+"); speaking="+sp+", note: "+n2.slice(0,80));
   await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log(fail?"FIREFOX CANCEL FAIL":"FIREFOX CANCEL PASS"); process.exit(fail?1:0);
  }
  fs.writeFileSync(BLOCK,"1"); await setup(); await rq("POST",`${BASE}/session/${SID}/window/rect`,{width:900,height:900});
  console.log("  info picked:",await pickV()); await sleep(1500); let n0=await note(); chk(/not downloaded yet/.test(n0)&&/Nothing was fetched/.test(n0)&&hf===0,"FH1 "+VN+" pre-download note with size and warning, no request: "+n0.slice(0,100));
  fs.unlinkSync(BLOCK); let h0=hf; await noteBtn(0);
  await until(async()=>ev("return /is loaded/.test(document.getElementById('piper-note').textContent)"),240000,"loaded"); chk(hf>h0,"FH2 download started only after Download now ("+(hf-h0)+" CONNECTs)");
  const o=await opfs(); chk(o[VID+".onnx"]===SHA[0],"FH3 stored model size "+JSON.stringify(o)); chk((await shaOf())===SHA[1],"FH4 stored model sha256 equals the pinned value (Firefox)");
  await play(); try{await until(async()=>ev("return speechSynthesis.speaking"),90000,"speak"); chk(true,"FH5 "+VN+" speaking in Firefox (headless, state only, not by ear)");}catch(e){chk(false,"FH5 speak: "+(await note()).slice(0,100));}
  await ev("document.getElementById('stop').click(); return 1"); await shot("ff-high-voice-speaking");
  fs.writeFileSync(BLOCK,"1"); let h1=hf; await reload(); console.log("  info picked after reload:",await pickV()); await sleep(6000); let n1=await note(); chk(/is stored in this extension/.test(n1)&&hf===h1,"FH6 after reload with network refused: stored copy recognised (size+sha), no request: "+n1.slice(0,80));
  await play(); try{await until(async()=>ev("return speechSynthesis.speaking"),90000,"speak2"); chk(true,"FH7 speaks from the stored copy with the network refused (headless)");}catch(e){chk(false,"FH7 speak offline");}
 }catch(e){ console.log("FAIL",e.stack||e.message); fail++; }
 await rq("DELETE",`${BASE}/session/${SID}`); g.kill(); proxy.close(); console.log("hf CONNECT attempts total",hf); console.log(fail?"FIREFOX HIGH VOICE FAIL":"FIREFOX HIGH VOICE PASS"); process.exit(fail?1:0);
})();
