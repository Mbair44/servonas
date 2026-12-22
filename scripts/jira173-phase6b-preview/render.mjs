import {build} from "esbuild";
import {chromium} from "playwright-core";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
import fs from "node:fs/promises";
import http from "node:http";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const here=path.join(root,"scripts/jira173-phase6b-preview");
const require=createRequire(path.join(root,"package.json"));
const mobileRequire=createRequire(path.join(root,"apps/mobile/package.json"));
const aliases={"react-native":"native.tsx","react-native-safe-area-context":"native.tsx","expo-router":"router.ts","expo-secure-store":"secure-store.ts","expo-crypto":"crypto.ts","expo-image-picker":"image-picker.ts"};
const local={"theme-provider":"theme.tsx","navigation-provider":"navigation-provider.tsx","customer-messaging":"customer-messaging.ts","supabase":"supabase.ts","api":"api.ts","dashboard-ui":"icons.tsx"};
const bundle=await build({entryPoints:[path.join(here,"entry.tsx")],bundle:true,write:false,format:"iife",platform:"browser",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"preview-adapters",setup(b){
 b.onResolve({filter:/.*/},args=>{
  if(aliases[args.path])return {path:path.join(here,aliases[args.path])};
  const base=path.basename(args.path);
  if(local[base]&&args.path.startsWith(".")&&!args.importer.endsWith("entry.tsx"))return {path:path.join(here,local[base])};
  if(args.path==="react"||args.path.startsWith("react/")||args.path.startsWith("react-dom"))return {path:require.resolve(args.path)};
  if(args.path==="@tanstack/react-query")return {path:mobileRequire.resolve(args.path)};
  return null;
 });
}}]});
const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif}button,input{font:inherit}button{cursor:pointer}input{outline:none}::-webkit-scrollbar{display:none}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';
const server=http.createServer((req,res)=>{if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles[0].text);}else{res.setHeader("content-type","text/html");res.end(html);}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--no-sandbox"]});
 const output=path.join(root,"docs/jira-173-phase6b-review/screens");await fs.mkdir(output,{recursive:true});
 for(const mode of ["light","dark"])for(const screen of ["inbox","unread","detail","failed","attachment","new","new-search","restricted","job"]){
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3});
  page.on("pageerror",e=>console.error(e));
  await page.goto("http://127.0.0.1:"+server.address().port+"/?mode="+mode+"&screen="+screen);
  if(screen==="restricted")await page.getByText("Office messaging access is required.").waitFor();
  else if(screen==="job")await page.getByText("Message customer").waitFor();
  else {
   await page.getByText("Morgan Family").first().waitFor();
   if(screen==="unread")await page.getByText("Unread",{exact:true}).click();
   if(["detail","failed","attachment"].includes(screen)){await page.getByText("Morgan Family").first().click();await page.getByPlaceholder("Type a message").waitFor();}
   if(["new","new-search"].includes(screen)){await page.getByText("＋ New").click();await page.getByText("Enter at least two characters.").waitFor();if(screen==="new-search"){await page.getByPlaceholder("Search existing customers").fill("Morgan");await page.getByText("+16025550123").waitFor();}}
  }
  await page.waitForTimeout(250);
  await page.screenshot({path:path.join(output,screen+"-"+mode+".png")});await page.close();
 }
}finally{await browser?.close();server.close();}
