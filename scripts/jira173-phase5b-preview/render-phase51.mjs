import {build} from "esbuild";
import {chromium} from "playwright-core";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
import fs from "node:fs/promises";
import http from "node:http";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const here=path.join(root,"scripts/jira173-phase5b-preview");
const require=createRequire(path.join(root,"package.json"));
const mobileRequire=createRequire(path.join(root,"apps/mobile/package.json"));
const aliases={
  "react-native":"phase51-native.tsx","react-native-safe-area-context":"native.tsx","expo-router":"router.ts",
};
const local={ "theme-provider":"theme.tsx","navigation-provider":"navigation.tsx","dashboard-ui":"icons.tsx","api":"phase51-api.ts" };
const bundle=await build({entryPoints:[path.join(here,"phase51.tsx")],bundle:true,write:false,format:"iife",platform:"browser",jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"preview-adapters",setup(b){
    b.onResolve({filter:/.*/},args=>{
      if(args.path==="expo-crypto")return {path:path.join(here,"phase51-crypto.ts")};
      if(aliases[args.path])return {path:path.join(here,aliases[args.path])};
      const base=path.basename(args.path);
      if(local[base]&&args.path.startsWith("."))return {path:path.join(here,local[base])};
      if(args.path==="react"||args.path.startsWith("react/")||args.path.startsWith("react-dom"))return {path:require.resolve(args.path)};
      if(args.path==="@servonas/shared")return {path:path.join(root,"packages/shared/src/index.ts")};
      if(args.path==="@tanstack/react-query")return {path:mobileRequire.resolve(args.path)};
      return null;
    });
  }}]});
const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif}button,input{font:inherit}button{cursor:pointer}input{outline:none}::-webkit-scrollbar{display:none}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';
const server=http.createServer((req,res)=>{if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles[0].text);}else{res.setHeader("content-type","text/html");res.end(html);}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const port=server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--no-sandbox"]});
  const output=path.join(root,"docs/jira-173-phase51a-review/screens");
  await fs.mkdir(output,{recursive:true});
  for(const sample of [
    {name:"pickup-light",mode:"light"},
    {name:"pickup-dark",mode:"dark"},
    {name:"both-review",mode:"light",target:"both",step:"review"},
    {name:"conflict-dark",mode:"dark",step:"conflict"},
    {name:"employee-search",mode:"light",step:"search"},
    {name:"reassign",mode:"light",target:"delivery",step:"reassign"},
    {name:"unassign",mode:"dark",target:"delivery",step:"unassign"},
    {name:"error-retry",mode:"dark",step:"error"},
    {name:"small-enlarged",mode:"light",width:320,height:740,scale:1.35}
  ]){
    const page=await browser.newPage({viewport:{width:sample.width??390,height:sample.height??844},deviceScaleFactor:2});
    page.on("pageerror",error=>console.error(error));
    await page.goto("http://127.0.0.1:"+port+"/?mode="+sample.mode+"&target="+(sample.target??"pickup")+"&scale="+(sample.scale??1)+"&failure="+(sample.step==="error"?"1":"0"));
    await page.getByText("Eligible technicians").waitFor();
    if(sample.step==="review"){await page.getByRole("button",{name:"Jordan Lee"}).click();await page.getByRole("button",{name:"Review assignment"}).click();await page.getByText("Confirm assignment",{exact:true}).waitFor();}
    if(sample.step==="conflict"){await page.getByRole("button",{name:"Taylor Brooks"}).click();await page.getByText("Technician has an overlapping rental operation.").waitFor();}
    if(sample.step==="search"){await page.getByLabel("Search technicians").fill("Jordan");}
    if(sample.step==="reassign"||sample.step==="unassign"||sample.step==="error"){
      await page.getByRole("button",{name:sample.step==="unassign"?"Unassign primary":"Jordan Lee"}).click();
      await page.getByRole("button",{name:"Review assignment"}).click();
      if(sample.step==="error"){
        await page.getByRole("button",{name:"Confirm assignment"}).click();
        await page.getByText("Connection interrupted. Review and retry.").waitFor();
      }
    }
    await page.evaluate(()=>document.activeElement?.blur());await page.mouse.move(0,0);
    await page.screenshot({path:path.join(output,sample.name+".png")});await page.close();
  }
}finally{await browser?.close();server.close();}
