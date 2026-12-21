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
  "react-native":"native.tsx","react-native-safe-area-context":"native.tsx","expo-router":"router.ts",
};
const local={ "theme-provider":"theme.tsx","navigation-provider":"navigation.tsx","dashboard-ui":"icons.tsx","api":"api.ts" };
const bundle=await build({entryPoints:[path.join(here,"phase5b.tsx")],bundle:true,write:false,format:"iife",platform:"browser",jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"preview-adapters",setup(b){
    b.onResolve({filter:/.*/},args=>{
      if(aliases[args.path])return {path:path.join(here,aliases[args.path])};
      const base=path.basename(args.path);
      if(local[base]&&args.path.startsWith("."))return {path:path.join(here,local[base])};
      if(args.path==="react"||args.path.startsWith("react/")||args.path.startsWith("react-dom"))return {path:require.resolve(args.path)};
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
  const output=path.join(root,"docs/jira-173-phase5b-review/screens");
  await fs.mkdir(output,{recursive:true});
  for(const sample of [{name:"01-list-light",mode:"light",width:390,height:844},{name:"02-list-dark",mode:"dark",width:390,height:844},
    {name:"03-filters-light",mode:"light",width:390,height:844,filters:true},{name:"04-empty-dark",mode:"dark",width:390,height:844,empty:true},
    {name:"05-small-light",mode:"light",width:320,height:740},{name:"06-active-filter",mode:"light",width:390,height:844,active:true},
    {name:"07-large-text",mode:"dark",width:320,height:740,scale:1.3}]){
    const page=await browser.newPage({viewport:{width:sample.width,height:sample.height},deviceScaleFactor:2});
    page.on("pageerror",error=>console.error(error));
    await page.goto("http://127.0.0.1:"+port+"/?mode="+sample.mode+"&scale="+(sample.scale??1));
    await page.getByText("Morgan Family").first().waitFor();
    if(sample.filters)await page.getByRole("button",{name:"Filters"}).click();
    if(sample.active){
      await page.getByRole("button",{name:"Filters"}).click();
      await page.getByRole("button",{name:"Confirmed",exact:true}).click();
      await page.getByRole("button",{name:"Apply filters"}).click();
      await page.getByText("Clear filters").waitFor();
    }
    if(sample.empty){await page.getByLabel("Search bookings").fill("no matching booking");await page.getByText("No bookings found").waitFor();}
    await page.screenshot({path:path.join(output,sample.name+".png")});
    if(sample.name==="01-list-light"){
      await page.getByRole("button",{name:"New Booking"}).click();
      const route=await page.evaluate(()=>window.__lastRoute);
      if(route?.pathname!=="/(office)/bookings/[businessId]/new"||route?.params?.returnTo!=="bookings")throw Error("New Booking navigation failed");
    }
    await page.close();
  }
}finally{await browser?.close();server.close();}
