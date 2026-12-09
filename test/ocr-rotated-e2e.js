/* A scanned page that is turned sideways (90 or 270 degrees) is read like the upright page, not as scrambled columns (Chromium, real OCR). */
const fs=require("node:fs"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MOCK=fs.readFileSync(path.join(__dirname,"fixtures/mock-speech.js"),"utf8");
let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{const dst=fs.mkdtempSync("/tmp/ra-rot-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","test","manifest.json"])fs.cpSync(path.join(EXT,i),path.join(dst,i),{recursive:true});
 const b=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst]});
 const sw=await b.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const read=async(f)=>{const p=await b.newPage();await p.evaluateOnNewDocument(MOCK);await p.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(600);
  await (await p.$("#file-input")).uploadFile(path.join(__dirname,"fixtures",f));
  await p.waitForFunction(()=>/^Loaded|rror|No readable/.test(document.getElementById("progress").textContent),{timeout:120000});await sleep(300);
  const t=await p.evaluate(()=>[...document.querySelectorAll("#text-view span")].map(e=>e.textContent).join(" "));await p.close();return t.replace(/\s+/g," ").trim()};
 const up=await read("scanned-en.pdf");
 chk(up.length>100,"upright scan is read ("+up.length+" chars)");
 for(const f of ["scanned-en-rot90.pdf","scanned-en-rot270.pdf"]){const t=await read(f);chk(t===up,f+" reads the same as the upright page ("+t.length+" vs "+up.length+" chars)");}
 await b.close();console.log(fail?"OCR ROTATED FAIL":"OCR ROTATED PASS");process.exit(fail?1:0);})().catch(e=>{console.log("FAIL",e);process.exit(1)});
