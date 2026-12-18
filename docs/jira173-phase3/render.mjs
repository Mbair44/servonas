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
 for(const before of [false,true]){
  await esbuild.build({entryPoints:[path.join(dir,"preview.tsx")],outfile:path.join(temp,before?"before.js":"after.js"),bundle:true,jsx:"automatic",platform:"browser",
   alias:{"react":react,"react-dom":dom,"react-native":path.join(dir,"native-preview.tsx"),"expo-secure-store":path.join(dir,"secure-preview.ts")},
   plugins:before?[{name:"baseline",setup(build){build.onLoad({filter:/components\/mobile-ui\.tsx$/},()=>({contents:execFileSync("git",["show","35f8c18f2663d94f158b5b60d76939db1887521a:apps/mobile/components/mobile-ui.tsx"],{cwd:root,encoding:"utf8"}),loader:"tsx",resolveDir:path.join(root,"apps/mobile/components")}));}}]:[]
  });
 }
 for(const name of ["before","after"])await writeFile(path.join(temp,name+".html"),`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif}button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}span{display:block;overflow-wrap:anywhere}</style><div id="root"></div><script src="${name}.js"></script>`);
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
 for(const [name,mode,width,height,large,flow] of [["before","light",390,844,false],["after","light",390,844,false],["after","dark",390,844,false],["after","dark",320,700,true],["after","dark",390,844,false,"field"]]){
  await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme",value:mode}]});
  await call("Page.navigate",{url:pathToFileURL(path.join(temp,name+".html")).href+"?"+(name==="before"?"before=1":flow?"flow="+flow:large?"large=1":"")});
  let ready=false;for(let i=0;i<100;i++){if(await evaluate('document.body.innerText.includes("Desert Events")||document.body.innerText.includes("Field Events")')){ready=true;break;}await new Promise(r=>setTimeout(r,50));}
  if(!ready)throw Error("Preview did not render: "+await evaluate("location.href+' '+document.body.innerText"));
  await new Promise(r=>setTimeout(r,120));
  const shot=await call("Page.captureScreenshot",{format:"png"});
  await writeFile(path.join(dir,"screenshots",`${name}-${mode}-${width}${large?"-large":flow?"-field":""}.png`),Buffer.from(shot.data,"base64"));
 }
 console.log("Rendered browser previews");
}finally{chrome?.kill();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
