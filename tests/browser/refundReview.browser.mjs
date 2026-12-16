import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
const require=createRequire(import.meta.url);
let esbuild;
try{esbuild=require("esbuild");}catch{esbuild=require(join(process.cwd(),"node_modules/.pnpm/esbuild@0.25.12/node_modules/esbuild"));}

test("refund review controls work on desktop and mobile and remain hidden for staff",async()=>{
 const bundle=await esbuild.build({stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
 import React from "react";
 import {createRoot} from "react-dom/client";
 import RefundReviewForm from "./components/RefundReviewForm";
 const role=new URLSearchParams(location.search).get("role");
 createRoot(document.getElementById("root")!).render(role==="owner"||role==="admin"?
 <RefundReviewForm paymentId="11111111-1111-4111-8111-111111111111" available={12250} currency="USD" requiresTax={true} amendments={[]}
 deferred={null} sources={[{id:"tax",label:"Booking tax",displayMode:"exclusive",lines:[{reference:"rent",amountCents:12000,taxCents:250}]}]}
 action={async form=>{(window as any).submitted=Object.fromEntries(form.entries());}}/>:<p>Financial access restricted</p>);
 `},bundle:true,write:false,platform:"browser",define:{"process.env.NODE_ENV":'"production"'},jsx:"automatic"});
 const css=await readFile("app/globals.css","utf8");
 const server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("Content-Type","text/javascript");res.end(bundle.outputFiles[0].text);}
  else if(req.url==="/style.css"){res.setHeader("Content-Type","text/css");res.end(css);}
  else{res.setHeader("Content-Type","text/html");res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script src="/bundle.js"></script>');}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const address=server.address(),dir=await mkdtemp(join(tmpdir(),"refund-browser-"));
 const chrome=spawn(process.env.CHROME_EXECUTABLE||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",["--headless","--no-sandbox","--disable-gpu","--remote-debugging-port=0",`--user-data-dir=${dir}`,"about:blank"]);
 try{
  const endpoint=await new Promise((resolve,reject)=>{
   let log="";const timer=setTimeout(()=>reject(Error("Chrome startup timed out")),15000);
   chrome.stderr.on("data",c=>{log+=c;const m=log.match(/DevTools listening on ws:\/\/([^/]+)/);if(m){clearTimeout(timer);resolve(m[1]);}});
   chrome.on("error",reject);
  });
  const targets=await (await fetch(`http://${endpoint}/json/list`)).json();
  const socket=new WebSocket(targets.find(t=>t.type==="page").webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let seq=0;const pending=new Map();
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(Error(m.error.message)):resolve(m.result);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
  const wait=async expression=>{for(let n=0;n<100;n++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,50));}throw Error("Timed out: "+expression);};
  const click=async label=>evaluate(`Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes(${JSON.stringify(label)})).click()`);
  const fill=async (label,value)=>evaluate(`(()=>{const el=Array.from(document.querySelectorAll("label")).find(l=>l.textContent.includes(${JSON.stringify(label)})).querySelector("input,textarea,select");const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:el.tagName==="SELECT"?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}));})()`);
  for(const width of [1440,390]){
   await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width===390});
   await send("Page.navigate",{url:`http://127.0.0.1:${address.port}/?role=owner`});
   await wait('!!document.querySelector("button")');await click("Request refund");
   await click("Use maximum");await fill("Refund amount","999999");await fill("Reason","Customer request");await click("Review request");
   await wait('!!document.querySelector("[role=alert]")');
   await click("Use maximum");await fill("Original tax evidence","tax");await fill("Line amount","12000");await fill("Tax (cents)","250");
   await click("Review request");await wait('document.body.textContent.includes("Review refund request")');
   await click("Cancel");await click("Request refund");await wait('!!document.querySelector("button")');
   await click("Use maximum");await fill("Reason","Customer request");await fill("Original tax evidence","tax");
   await fill("Line amount","12000");await fill("Tax (cents)","250");await click("Review request");
   await wait('!!document.querySelector("input[name=confirm]")');
   await evaluate('document.querySelector("input[name=confirm]").click()');await click("Submit for review");
   await wait('window.submitted?.amountCents==="12250"');
   assert.equal(await evaluate("window.submitted.paymentId"),"11111111-1111-4111-8111-111111111111");
   await send("Page.navigate",{url:`http://127.0.0.1:${address.port}/?role=staff`});
   await wait('document.body.textContent.includes("Financial access restricted")');
   assert.equal(await evaluate('document.querySelectorAll("button").length'),0);
  }
  socket.close();
 }finally{chrome.kill();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
