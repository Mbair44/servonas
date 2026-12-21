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
const local={ "theme-provider":"theme.tsx","navigation-provider":"navigation.tsx","dashboard-ui":"icons.tsx","api":"calendar-api.ts" };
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
  const output=path.join(root,"docs/jira-173-phase5c-review/screens");
  await fs.mkdir(output,{recursive:true});
  for(const sample of [
    {name:"01-month-light",mode:"light",width:390,height:844},
    {name:"02-month-dark",mode:"dark",width:390,height:844},
    {name:"03-selected-agenda",mode:"light",width:390,height:844,agenda:true},
    {name:"04-multi-day",mode:"dark",width:390,height:844,day:"December 24",agenda:true},
    {name:"05-pickup-different-date",mode:"light",width:390,height:844,day:"December 25",agenda:true},
    {name:"06-filtered",mode:"light",width:390,height:844,filtered:true},
    {name:"07-empty",mode:"dark",width:390,height:844,day:"December 30",agenda:true},
    {name:"08-small",mode:"light",width:320,height:740},
    {name:"09-enlarged-text",mode:"dark",width:320,height:740,scale:1.5,agenda:true},
    {name:"10-day-view",mode:"light",width:390,height:844,dayMode:true}
  ]){
    const page=await browser.newPage({viewport:{width:sample.width,height:sample.height},deviceScaleFactor:2});
    page.on("pageerror",error=>console.error(error));
    await page.clock.setFixedTime(new Date("2026-12-22T17:00:00Z"));
    await page.goto("http://127.0.0.1:"+port+"/?mode="+sample.mode+"&scale="+(sample.scale??1));
    await page.getByText("Morgan Family").first().waitFor();
    await page.getByRole("button",{name:"Calendar",exact:true}).click();
    await page.getByRole("button",{name:/December 22, today/}).waitFor();
    if(sample.filtered){
      await page.getByRole("button",{name:"Filters"}).click();
      await page.getByRole("button",{name:"Confirmed",exact:true}).click();
      await page.getByRole("button",{name:"Apply filters"}).click();
    }
    if(sample.dayMode)await page.getByRole("button",{name:"Day",exact:true}).click();
    if(sample.day)await page.getByRole("button",{name:new RegExp("^"+sample.day+"(?:,|$)")}).click();
    if(sample.agenda)await page.getByText(/ · Agenda/).evaluate(el=>el.scrollIntoView({block:"start"}));
    await page.evaluate(()=>document.activeElement?.blur());
    await page.mouse.move(0,0);
    await page.screenshot({path:path.join(output,sample.name+".png")});
    if(sample.name==="01-month-light"){
      await page.getByRole("button",{name:/^December 24,/}).click();
      await page.getByRole("button",{name:"Day",exact:true}).click();
      await page.getByRole("button",{name:"Next day"}).click();
      await page.getByText(/Friday, Dec 25 · Agenda/).waitFor();
      await page.getByRole("button",{name:"List",exact:true}).click();
      await page.getByRole("button",{name:"Calendar",exact:true}).click();
      await page.getByText(/Friday, Dec 25 · Agenda/).waitFor();
      await page.getByRole("button",{name:/Open booking 1043, pickup/}).click();
      await page.getByText("Booking overview").waitFor();
      await page.getByRole("button",{name:"Close"}).click();
    }
    await page.close();
  }
}finally{await browser?.close();server.close();}
