/* Arabic (rtl) document with MOCK speech (not audio): Play highlights sentence 1; clicking sentence 3 moves the .speaking highlight to
 * sentence 3 and the text handed to the mock engine is sentence 3's text; Back/Forward move the highlight. 390x700 and 320x568. */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME||process.env.E2E_BROWSER,MOCK=fs.readFileSync(path.join(__dirname,"fixtures/mock-speech.js"),"utf8");
function extId(){const m=JSON.parse(fs.readFileSync(path.join(EXT,"manifest.json"),"utf8"));const hex=require("node:crypto").createHash("sha256").update(Buffer.from(m.key,"base64")).digest("hex").slice(0,32);return hex.split("").map(c=>String.fromCharCode(97+parseInt(c,16))).join("");}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const ck=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{
 const f=path.join(fs.mkdtempSync("/tmp/ra-ah-"),"ar6.txt");
 const S=["\u0628\u062f\u0623 \u0627\u0644\u0645\u0647\u0631\u062c\u0627\u0646 \u0645\u0633\u0627\u0621 \u0627\u0644\u062c\u0645\u0639\u0629.","\u0633\u064a\u0628\u064a\u0639 \u0627\u0644\u0628\u0627\u0626\u0639\u0648\u0646 \u0627\u0644\u062e\u0628\u0632 \u0648\u0627\u0644\u0632\u064a\u062a\u0648\u0646.","\u0633\u064a\u0634\u0627\u0631\u0643 \u0627\u0644\u0623\u0637\u0641\u0627\u0644 \u0641\u064a \u0645\u0648\u0643\u0628 \u0627\u0644\u0641\u0648\u0627\u0646\u064a\u0633.","\u0633\u062a\u0641\u062a\u062d \u0627\u0644\u0645\u062a\u0627\u062c\u0631 \u0623\u0628\u0648\u0627\u0628\u0647\u0627 \u0645\u0628\u0643\u0631\u0627.","\u0627\u0644\u0645\u0648\u0633\u064a\u0642\u0649 \u062a\u0628\u062f\u0623 \u0639\u0646\u062f \u0627\u0644\u063a\u0631\u0648\u0628.","\u062a\u0646\u062a\u0647\u064a \u0627\u0644\u0623\u0645\u0633\u064a\u0629 \u0628\u0627\u0644\u0623\u0644\u0639\u0627\u0628 \u0627\u0644\u0646\u0627\u0631\u064a\u0629."];
 fs.writeFileSync(f,S.join(" "));
 const browser=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+EXT,"--disable-extensions-except="+EXT,"--user-data-dir="+fs.mkdtempSync("/tmp/ra-ah-p-")]});
 const id=extId();
 for(const [w,h] of [[390,700],[320,568]]){
  const pg=await browser.newPage();await pg.setViewport({width:w,height:h});await pg.evaluateOnNewDocument(MOCK);await pg.goto(`chrome-extension://${id}/reader/reader.html`);
  await (await pg.$("#file-input")).uploadFile(f);await pg.waitForFunction(()=>document.querySelectorAll("#text-view .sentence").length>=6,{timeout:15000});await sleep(600);
  const st=()=>pg.evaluate(()=>({dir:getComputedStyle(document.getElementById("text-view")).direction,iw:innerWidth,sw:document.documentElement.scrollWidth,n:document.querySelectorAll("#text-view .sentence").length,sp:[...document.querySelectorAll("#text-view .sentence")].map((e,i)=>e.classList.contains("speaking")?i:-1).filter(i=>i>=0),last:(window.__mockSpeech&&window.__mockSpeech.spoken.slice(-1)[0])||[...document.querySelectorAll("#__mock_speech_log span")].slice(-1).map(e=>e.textContent)[0]||null,txt:[...document.querySelectorAll("#text-view .sentence")].map(e=>e.textContent.trim())}));
  let s=await st();ck(s.dir==="rtl"&&s.n===6,`@${w}: rtl document, 6 sentences (innerWidth ${s.iw}, scrollWidth ${s.sw})`);
  await pg.select("#language","ar").catch(()=>{});await sleep(800);
  const note=await pg.evaluate(()=>document.getElementById("progress").textContent);const rm=/resumed at (\d+) of/.exec(note);const want=rm?String(+rm[1]-1):"0";
  await pg.click("#play-toggle");await sleep(1500);s=await st();ck(s.sp.join()===want,`@${w}: Play highlights sentence ${+want+1} (${rm?"the reader resumed a saved position for this file: "+note.slice(0,60):"fresh file"}; speaking idx ${s.sp.join()||"none"})`);
  await pg.click("#text-view .sentence:nth-child(3)");await sleep(1500);s=await st();
  ck(s.sp.join()==="2",`@${w}: click sentence 3 moves highlight to it (speaking idx ${s.sp.join()||"none"})`);
  ck(!!s.last&&s.last.trim()===s.txt[2],`@${w}: text given to the mock engine is sentence 3 (${s.last?s.last.slice(0,20):"none"})`);
  await pg.click("#next");await sleep(1200);s=await st();ck(s.sp.join()==="3",`@${w}: Forward moves to sentence 4 (idx ${s.sp.join()||"none"})`);
  await pg.click("#prev");await sleep(1200);s=await st();ck(s.sp.join()==="2",`@${w}: Back returns to sentence 3 (idx ${s.sp.join()||"none"})`);
  await pg.evaluate(()=>document.getElementById("text-view").scrollIntoView());await pg.screenshot({path:path.join(process.env.RA_OUT||"/tmp","ah-"+w+".png")});
  await pg.click("#stop").catch(()=>{});await pg.close();
 }
 await browser.close();console.log(fail?"ARABIC HIGHLIGHT FAIL":"ARABIC HIGHLIGHT PASS (mock speech)");process.exit(fail?1:0);
})();
