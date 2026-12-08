/* A flyer with 2 or 3 long lines per column reads down each column, not across (Chromium, text-layer PDFs). */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MOCK=fs.readFileSync(path.join(__dirname,"fixtures/mock-speech.js"),"utf8");
let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{const dst=fs.mkdtempSync("/tmp/ra-fl-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","test","manifest.json"])fs.cpSync(path.join(EXT,i),path.join(dst,i),{recursive:true});
 const txt=path.join(os.tmpdir(),"ra-fl-doc.txt");fs.writeFileSync(txt,"One sentence here. Two sentence here. Three sentence here. Four sentence here. Five sentence here. Six sentence here.");
 const b=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync(path.join(os.tmpdir(),"ra-fl-p-"))]});
 const sw=await b.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const open=async()=>{const p=await b.newPage();await p.evaluateOnNewDocument(MOCK);await p.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(600);return p;};
 const status=(p)=>p.evaluate(()=>document.getElementById("progress").textContent);
 for(const [n,exp] of [["flyer-2rows",["Spring fair","Local bakers","Parking is","Food tickets"]],["flyer-3rows",["Spring fair","Local bakers","Children paint","Parking is","Food tickets","Dogs are"]]]){
 const p=await open();await (await p.$("#file-input")).uploadFile(path.join(EXT,"test/fixtures",n+".pdf"));
 await p.waitForFunction(()=>/^(Loaded|Could not|No readable)/.test(document.getElementById("progress").textContent),{timeout:30000});
 const got=await p.evaluate(()=>[...document.querySelectorAll(".sentence")].map(x=>x.textContent.trim()));
 chk(got.length===exp.length&&exp.every((e,i)=>got[i]&&got[i].startsWith(e)),n+" reads down each column ("+JSON.stringify(got.map(x=>x.slice(0,14)))+")");await p.close();}
 await b.close();console.log(fail?"FLYER FAIL":"FLYER PASS");process.exit(fail?1:0);})().catch(e=>{console.log("FAIL",e);process.exit(1)});
