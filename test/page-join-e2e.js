/* A sentence cut by a PDF page break is read as one sentence (Chromium headless, real PDF files made by wkhtmltopdf and LibreOffice). */
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const puppeteer=require(process.env.RA_PUPPETEER_CORE||"puppeteer-core");
const EXT=path.resolve(__dirname,".."),CHROME=process.env.RA_CHROME;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fail=0;const chk=(c,m)=>{console.log(c?"  ok:":"  FAIL:",m);if(!c)fail++;};
(async()=>{const dst=fs.mkdtempSync("/tmp/ra-pj-ext-");for(const i of ["shared","content","popup","reader","icons","vendor","piper","manifest.json"])fs.cpSync(path.join(EXT,i),path.join(dst,i),{recursive:true});
 const b=await puppeteer.launch({executablePath:CHROME,headless:"new",args:["--no-sandbox","--disable-gpu","--disable-features=DisableLoadExtensionCommandLineSwitch","--load-extension="+dst,"--disable-extensions-except="+dst,"--user-data-dir="+fs.mkdtempSync(path.join(os.tmpdir(),"ra-pj-p-"))]});
 const sw=await b.waitForTarget(t=>t.type()==="service_worker",{timeout:15000});const id=new URL(sw.url()).host;
 const load=async(f)=>{const p=await b.newPage();await p.goto(`chrome-extension://${id}/reader/reader.html`);await sleep(600);await (await p.$("#file-input")).uploadFile(path.join(__dirname,"fixtures",f));
  await p.waitForFunction(()=>/^Loaded|Could not|No readable/.test(document.getElementById("progress").textContent),{timeout:60000});await sleep(200);
  const s=await p.evaluate(()=>[...document.querySelectorAll("#text-view span")].map(e=>e.textContent.trim()));await p.close();return s;};
 const endsOk=(x)=>/[.!?\u061F\u06D4]$/.test(x);
 const en=await load("pagecut-en.pdf");chk(en.length===160,"English PDF with 3 sentences cut by page breaks: 160 sentences (163 before the fix), got "+en.length);chk(en.every(endsOk),"every English sentence ends with end punctuation");
 const ar=await load("pagecut-ar.pdf");chk(ar.length===90,"Arabic PDF with 2 cut sentences: 90 sentences (92 before the fix), got "+ar.length);chk(ar.every(endsOk),"every Arabic sentence ends with end punctuation");
 const ft=await load("pagecut-footer.pdf");chk(ft.length===126,"PDF with a 'Page N' footer on each page: still 126 sentences (no join through the footer), got "+ft.length);
 const af=await load("pagecut-ar-footer.pdf");chk(af.length===93,"Arabic PDF with an Arabic-Indic footer (\u0635\u0641\u062D\u0629 \u0661): 93 sentences, no join through the footer, got "+af.length);chk(af.filter(x=>x.includes("\u0635\u0641\u062D\u0629")).every(x=>x.endsWith("\u0635\u0641\u062D\u0629 \u0661")),"the footer is never inside a sentence");
 const ah=await load("pagecut-ar-header.pdf");chk(ah.length===92,"Arabic PDF with an Arabic-Indic page number at the TOP of each page: 92 sentences, no join through it, got "+ah.length);chk(ah.every(x=>!/[^\s]\s\u0635\u0641\u062D\u0629 \u0662\s/.test(x)),"the header is never inside a sentence");
 await b.close();console.log(fail?"PAGE JOIN FAIL":"PAGE JOIN PASS");process.exit(fail?1:0);})().catch(e=>{console.log("FAIL",e);process.exit(1)});
