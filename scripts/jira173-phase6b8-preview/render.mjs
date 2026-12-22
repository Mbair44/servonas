import {build} from "esbuild";
import {chromium} from "playwright-core";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
import fs from "node:fs/promises";
import http from "node:http";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const here=path.join(root,"scripts/jira173-phase6b8-preview");
const previous=path.join(root,"scripts/jira173-phase6b-preview");
const require=createRequire(path.join(root,"package.json"));
const bundle=await build({entryPoints:[path.join(here,"entry.tsx")],bundle:true,write:false,format:"iife",platform:"browser",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"native-preview",setup(b){
 b.onResolve({filter:/.*/},args=>{
  if(args.path==="react-native"||args.path==="react-native-safe-area-context")return {path:path.join(here,"native.tsx")};
  if(args.path.startsWith(".")&&path.basename(args.path)==="theme-provider")return {path:path.join(previous,"theme.tsx")};
  if(args.path==="react"||args.path.startsWith("react/")||args.path.startsWith("react-dom"))return {path:require.resolve(args.path)};
  return null;
 });
}}]});
const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif}button{font:inherit}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>';
const server=http.createServer((req,res)=>{if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles[0].text);}else{res.setHeader("content-type","text/html");res.end(html);}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--no-sandbox"]});
 const out=process.env.REVIEW_OUTPUT??path.join(root,"docs/jira-173-phase6b8-review");await fs.mkdir(out,{recursive:true});
 for(const role of ["office","technician"])for(const mode of ["light","dark"]){
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3});
  await page.goto("http://127.0.0.1:"+server.address().port+"/?role="+role+"&mode="+mode);
  await page.getByText(role==="office"?"Today’s operations":"Next assigned job").waitFor();
  await page.screenshot({path:path.join(out,role+"-"+mode+".png")});await page.close();
 }
}finally{await browser?.close();server.close();}
