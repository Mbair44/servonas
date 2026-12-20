// Run with Node 24 and the workspace's installed pnpm dependencies and Chrome.
// This renders a browser adapter, not a native simulator.
import {createRequire} from "node:module";
import {spawn,execFileSync} from "node:child_process";
import {readFile,writeFile,mkdtemp,rm,mkdir,readdir} from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {fileURLToPath,pathToFileURL} from "node:url";
const dir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(dir,"../..");
const require=createRequire(import.meta.url),store=path.join(root,"node_modules/.pnpm");
const modules=await readdir(store);
const pkg=(prefix,name)=>path.join(store,modules.find(v=>v.startsWith(prefix)), "node_modules",name);
const esbuild=require(pkg("esbuild@0.25.12","esbuild"));
const react=pkg("react@19.2.7","react"),dom=pkg("react-dom@19.2.7_react@19.2.7","react-dom");
const temp=await mkdtemp(path.join(os.tmpdir(),"servonas-preview-"));
let chrome;
try{
 await esbuild.build({entryPoints:[path.join(dir,"preview.tsx")],outfile:path.join(temp,"after.js"),bundle:true,jsx:"automatic",platform:"browser",
   alias:{"react":react,"react-dom":dom,"react-native":path.join(dir,"native-preview.tsx"),"expo-secure-store":path.join(dir,"secure-preview.ts")}});
 await writeFile(path.join(temp,"after.html"),`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif}button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}span{display:block;overflow-wrap:anywhere}</style><div id="root"></div><script src="after.js"></script>`);
 const profile=path.join(temp,"profile");
 chrome=spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",["--headless=new","--disable-gpu","--no-first-run","--disable-background-networking","--remote-debugging-pipe","--user-data-dir="+profile],{stdio:["ignore","ignore","ignore","pipe","pipe"]});
 let seq=0,buffer="",pending=new Map();
 chrome.stdio[4].on("data",chunk=>{buffer+=chunk.toString();let i;while((i=buffer.indexOf("\0"))>=0){const raw=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!raw)continue;const m=JSON.parse(raw);if(m.method==="Runtime.exceptionThrown")console.error(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}});
 chrome.on("exit",()=>{for(const p of pending.values())p.reject(Error("Chrome exited"));});
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+"\0");});
 const {targetId}=await send("Target.createTarget",{url:"about:blank"}),{sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
 const call=(m,p)=>send(m,p,sessionId),evaluate=async expression=>(await call("Runtime.evaluate",{expression,returnByValue:true})).result.value;
 await call("Page.enable");await call("Runtime.enable");
 await mkdir(path.join(dir,"screenshots"),{recursive:true});
 for(const [name,mode,query] of [["owner-financial-light","light","financial"],["owner-financial-dark","dark","financial"],["owner-financial-disabled","light",""],["owner-financial-unavailable","dark","unavailable"],["manager","light","manager"],["technician-compact","light","tech"],["technician-break","dark","tech&shift=On%20Break"]]){
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:mode}]});
  await call("Page.navigate",{url:pathToFileURL(path.join(temp,"after.html")).href+"?"+query});
  let ready=false;for(let i=0;i<100;i++){if(await evaluate('document.body.innerText.includes("BROWSER PREVIEW")')){ready=true;break;}await new Promise(r=>setTimeout(r,50));}
  if(!ready)throw Error("Preview did not render: "+await evaluate("document.body.innerText"));
  if(query.includes("financial")||query.includes("unavailable"))
   await evaluate("Array.from(document.querySelectorAll('span')).find(e=>e.textContent==='Financial overview')?.scrollIntoView({block:'start'})");
  if(query.includes("tech"))
   await evaluate("Array.from(document.querySelectorAll('span')).find(e=>e.textContent==='Time clock')?.scrollIntoView({block:'start'})");
  await new Promise(r=>setTimeout(r,120));
  const shot=await call("Page.captureScreenshot",{format:"png"});
  await writeFile(path.join(dir,"screenshots",name+".png"),Buffer.from(shot.data,"base64"));
 }
 console.log("Rendered browser previews");
}finally{chrome?.kill();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
