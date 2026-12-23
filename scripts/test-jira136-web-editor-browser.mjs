// Synthetic browser acceptance. Requires esbuild and a local Chromium executable.
// All requests are intercepted in the page. No production credentials are used.
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
const require=createRequire(import.meta.url);
const esbuild=require(process.env.JIRA136_ESBUILD_PATH||"esbuild");
const chrome=process.env.CHROME_BIN;
if(!chrome)throw new Error("Set CHROME_BIN to a local Chromium executable.");
const root=resolve(import.meta.dirname,"..");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import {EditRentalItems} from "./components/EditRentalItems";
const product={id:"table",name:"Table",category:"Furniture",priceCents:1000,imageUrl:null,allowQuantity:true,availableQuantity:10};
const editor={bookingNumber:182,lines:[{id:"line",productId:"chair",name:"Chair",quantity:4,unitPriceCents:250,removable:true}],
 products:[product],discountBasisPoints:3000,totalCents:4170,paidCents:2085,balanceDueCents:2085,taxCents:320};
let calls=[];
window.fetch=async (url,options)=>{
 const path=String(url),body=options?.body?JSON.parse(options.body):{};calls.push({path,body});
 let result;
 if(path.includes("package-editor?"))result=editor;
 else if(body.action==="preview")result={summary:{original:{totalCents:4170,paidCents:2085,taxCents:320},
  revised:{totalCents:path.includes("removal")?3820:4946,balanceDueCents:path.includes("removal")?1735:2861,taxCents:320},
  plan:{grossCents:1000,discountCents:300}},displayedSummaryHash:"hash"};
 else if(body.action==="propose")result={amendmentId:"amendment",revisionId:"revision",displayedSummaryHash:"hash"};
 else if(path.endsWith("/accept"))result={accepted:true};
 else if(path.endsWith("-commit"))result={committed:true};
 else throw Error("Unexpected request "+path);
 return {ok:true,json:async()=>result};
};
createRoot(document.getElementById("root")).render(<EditRentalItems businessSlug="fixture" bookingId="booking"/>);
const wait=async fn=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error("Timed out: "+fn);};
const button=text=>Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()===text);
const click=async text=>{try{await wait(()=>button(text)&&!button(text).disabled);}catch{throw Error("Button unavailable: "+text);}button(text).click();};
const input=async (selector,value)=>{
 const el=document.querySelector(selector);const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
 setter.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));
};
const labelClick=async text=>{const el=Array.from(document.querySelectorAll("label")).find(x=>x.textContent.includes(text));if(!el)throw Error("Missing "+text);el.querySelector("input").click();};
const run=async()=>{
 const narrow=new URL(location.href).searchParams.get("mode")==="mobile";
 if(matchMedia("(max-width:650px)").matches!==narrow)throw Error("Unexpected responsive breakpoint");
 await click("Edit Rental Items");await wait(()=>document.querySelector("dialog[open]")&&document.body.textContent.includes("Table"));
 document.querySelector('[aria-label="Add Table"]').click();
 await input('input[maxlength="1000"]',"Approved discount");
 await labelClick("authorized to extend");await click("Review changes");
 await wait(()=>document.body.textContent.includes("Revised outstanding"));
 await click("Save proposal");await wait(()=>document.body.textContent.includes("How and when"));
 await input('input[maxlength="1000"]:last-of-type',"Customer confirmed by phone");
 // Set the acceptance field explicitly, since the reason field remains in the summary.
 const fields=Array.from(document.querySelectorAll('input[maxlength="1000"]'));
 const last=fields.at(-1),setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
 setter.call(last,"Customer confirmed by phone");last.dispatchEvent(new Event("input",{bubbles:true}));last.dispatchEvent(new Event("change",{bubbles:true}));
 await labelClick("customer accepted");await click("Record acceptance");await click("Confirm and save changes");
 await wait(()=>document.body.textContent.includes("Rental items updated"));await click("Done");
 await click("Edit Rental Items");await wait(()=>document.querySelector('[aria-label="Remove one Chair"]'));
 document.querySelector('[aria-label="Remove one Chair"]').click();
 const fields2=Array.from(document.querySelectorAll('input[maxlength="1000"]'));const el=fields2[0];
 setter.call(el,"Customer requested removal");el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));
 await click("Review changes");await wait(()=>document.body.textContent.includes("Revised outstanding"));
 if(!calls.some(c=>c.path.includes("package-removal-proposal")&&c.body.action==="preview"))throw Error("Missing removal preview");
 document.querySelector('[aria-label="Add Table"]').click();
 await wait(()=>document.body.textContent.includes("authorized to extend"));
 await labelClick("authorized to extend");
 await click("Review changes");
 await wait(()=>calls.some(c=>c.path.includes("package-removal-proposal")&&c.body.action==="preview"&&c.body.additions?.length&&c.body.removals?.length));
 if(!calls.some(c=>c.path.includes("package-commit")))throw Error("Missing addition commit");
 document.body.dataset.result="pass";
};
setTimeout(()=>run().catch(e=>{document.body.dataset.result="fail";document.body.dataset.error=e.message;}),50);
`;
const built=await esbuild.build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,write:false,outdir:"/tmp/jira136-browser-assets",
 platform:"browser",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"development"'},
 plugins:[{name:"local-router",setup(build){
  build.onResolve({filter:/^next\/navigation$/},()=>({path:"router",namespace:"fixture"}));
  build.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:"export const useRouter=()=>({refresh(){}})",loader:"js"}));
 }}]});
const js=built.outputFiles.find(f=>f.path.endsWith(".js")).contents;
const css=built.outputFiles.find(f=>f.path.endsWith(".css"))?.contents??"";
const server=createServer((req,res)=>{
 if(req.url==="/app.js"){res.setHeader("content-type","text/javascript");res.end(js);}
 else if(req.url==="/app.css"){res.setHeader("content-type","text/css");res.end(css);}
 else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port;
try {
 for(const size of ["1280,900","390,844"]){
  const dir=await mkdtemp(join(tmpdir(),"jira136-chrome-"));
  const result=await new Promise((resolve,reject)=>{
   const p=spawn(chrome,["--headless","--disable-gpu","--disable-breakpad","--disable-crash-reporter","--no-first-run","--no-default-browser-check",
    "--user-data-dir="+dir,"--window-size="+size,"--virtual-time-budget=12000","--dump-dom",url+"?mode="+(size.startsWith("390")?"mobile":"desktop")]);
   let out="",err="";p.stdout.on("data",d=>out+=d);p.stderr.on("data",d=>err+=d);
   p.on("error",reject);p.on("close",code=>resolve({code,out,err}));
  });
  const passed=result.out.includes('data-result="pass"');
  const chromeTeardownIssue=result.err.includes("Teardown watchdog expired");
  if(!passed||(result.code!==0&&!chromeTeardownIssue)){
   const message=result.out.match(/data-error="([^"]*)"/)?.[1]??result.err.slice(-500);
   throw new Error("Browser test "+size+" failed (exit "+result.code+"): "+message+" DOM: "+result.out.slice(0,300));
  }
  if(result.code!==0)console.warn("Chrome reported a teardown watchdog after assertions passed.");
  console.log("Synthetic editor browser acceptance passed at "+size);
 }
}finally{server.close();}
