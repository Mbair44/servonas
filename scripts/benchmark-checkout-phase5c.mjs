import {createServer} from "node:http";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {build} from "esbuild";
import {chromium,webkit} from "playwright-core";

// Controlled browser fixture benchmark. API latency is simulated and is never
// representative of production provider or database latency.
const bundle=await build({entryPoints:["tests/browser/checkoutNavigationHarness.tsx"],bundle:true,platform:"browser",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"test"',"process.env":"{}"},outfile:"/tmp/phase5c.js",write:false});
const css=await readFile("app/globals.css");
const server=createServer((req,res)=>{
 if(req.url==="/start"){res.setHeader("content-type","text/html");res.end('<!doctype html><button id="continue" onclick="sessionStorage.setItem(\'checkoutStart\',Date.now());location.href=\'/?mode=rental&checkout=1\'">Continue booking</button>');}
 else if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles.find(f=>f.path.endsWith(".js")).contents);}
 else if(req.url==="/globals.css"){res.setHeader("content-type","text/css");res.end(css);}
 else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const results=[];
try{
 for(const [name,engine,options] of [["Chrome",chromium,{channel:"chrome"}],["WebKit",webkit,{}]]){
  const browser=await engine.launch({headless:true,...options});
  try{for(const width of [390,1280])for(let sample=0;sample<3;sample++){
   const page=await browser.newPage({viewport:{width,height:900}});
   const counts={};
   await page.route("**/api/**",async route=>{
    const url=route.request().url(),path=new URL(url).pathname.split("/").pop();
    counts[path]=(counts[path]??0)+1;
    let json={};
    if(path==="customer-addons"){await new Promise(r=>setTimeout(r,450));json={addons:[],themedBanners:[],generatorAvailability:"not_configured",electrical:{items:[],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};}
    else if(path==="setup-service")json={enabled:false,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
    else if(path==="rental-prices")json={prices:[{rentalItemId:"20000000-0000-4000-8000-000000000001",baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000}]};
    else if(path==="rental-availability")json={availability:{"20000000-0000-4000-8000-000000000001":50},bufferMinutes:0};
    else if(path==="smart-upsells")json={categories:[]};
    await route.fulfill({json});
   });
   // A fresh checkout navigation with a server-provided cart seed.
   await page.goto(origin+"/start");
   await page.getByRole("button",{name:"Continue booking"}).click();
   await page.locator('input[name="firstName"]').waitFor({state:"visible",timeout:15000});
   const ms=await page.evaluate(()=>Date.now()-Number(sessionStorage.getItem("checkoutStart")));
   results.push({browser:name,width,sample,interactiveMs:Math.round(ms),apiRequests:counts});
   if(process.env.SCREENSHOT_DIR&&sample===0){await mkdir(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:`${process.env.SCREENSHOT_DIR}/${name}-${width}.png`,fullPage:true});}
   await page.close();
  }}finally{await browser.close();}
 }
}finally{await new Promise(resolve=>server.close(resolve));}
console.log(JSON.stringify({environment:"Local browser, synthetic API responses with 450ms accessory delay; click to visible form",results},null,2));
