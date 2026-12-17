import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile,mkdir} from "node:fs/promises";
import {build} from "esbuild";
import {chromium,webkit} from "playwright-core";

let server,origin;const browsers=[];
before(async()=>{
 const bundle=await build({entryPoints:["tests/browser/checkoutNavigationHarness.tsx"],bundle:true,platform:"browser",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"test"',"process.env":"{}"},outfile:"/tmp/phase5c-test.js",write:false});
 const css=await readFile("app/globals.css");
 server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles.find(f=>f.path.endsWith(".js")).contents);}
  else if(req.url==="/globals.css"){res.setHeader("content-type","text/css");res.end(css);}
  else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));origin="http://127.0.0.1:"+server.address().port;
 for(const [name,engine,opts] of [["Chrome",chromium,{channel:"chrome"}],["WebKit",webkit,{}]]){
  try{browsers.push([name,await engine.launch({headless:true,...opts})]);}
  catch(error){if(process.env.CHECKOUT_REQUIRE_BROWSERS==="1")throw error;console.warn(name,error.message.split("\n")[0]);}
 }
 assert.ok(browsers.length);
});
after(async()=>{for(const [,browser] of browsers)await browser.close();await new Promise(resolve=>server?.close(resolve));});
async function open(browser,width,mode){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
 page.setDefaultTimeout(7000);
 const calls=[];let release;
 const pending=new Promise(resolve=>{release=resolve;});
 await page.route("**/api/**",async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.split("/").pop();calls.push(path);
  let json={};
  if(path==="customer-addons"){
   await pending;
   json={addons:[],themedBanners:[],generatorAvailability:"not_configured",electrical:{items:[],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};
  }else if(path==="mixed-cart"){
   const body=req.postDataJSON(),lines=(body.selections??[]).map(line=>({...line,name:line.kind==="package"?"Package":"Table",unitPriceCents:10000,subtotalCents:10000*line.quantity}));
   json={lines,rentalSubtotalCents:10000,addonSubtotalCents:0,discountCents:0,totalCents:10000,available:true,issues:[],eligibleAddons:[],equipment:[{inventoryItemId:"20000000-0000-4000-8000-000000000001",quantity:1}]};
  }else if(path==="setup-service")json={enabled:false,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
  else if(path==="rental-prices")json={prices:[{rentalItemId:"20000000-0000-4000-8000-000000000001",baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000},{rentalItemId:"20000000-0000-4000-8000-000000000002",baseUnitPriceCents:500,additionalDayUnitPriceCents:500,rentalDays:1,totalUnitPriceCents:500}]};
  else if(path==="rental-availability")json={availability:{"20000000-0000-4000-8000-000000000001":50,"20000000-0000-4000-8000-000000000002":50},bufferMinutes:0};
  else if(path==="smart-upsells")json={categories:[]};
  else if(path==="smart-upsells-available")json={available:[]};
  await route.fulfill({json});
 });
 await page.goto(`${origin}/?mode=${mode}&checkout=1&visual=1`);
 return {page,calls,release};
}
test("checkout details appear before accessory validation and recommended rentals add in one action",async()=>{
 for(const [name,browser] of browsers)for(const width of [390,1280])for(const mode of ["rental","furniture","mixed","christmas"]){
  const {page,calls,release}=await open(browser,width,mode);
  try{
   await page.locator('input[name="firstName"]').waitFor({state:"visible",timeout:10000});
   assert.equal(await page.locator('input[name="agreementAccepted"]').isDisabled(),true);
   assert.ok(calls.filter(path=>path==="customer-addons").length<=1);
   release();
   if(mode==="rental"||mode==="mixed"){
    const add=page.getByRole("button",{name:"Add Extra chairs"});
    await add.waitFor();
    await add.evaluate(el=>{el.click();el.click();});
    const quantity=page.getByRole("spinbutton",{name:"Extra chairs quantity"});
    await quantity.waitFor();await page.waitForFunction(()=>document.querySelector('input[aria-label="Extra chairs quantity"]')?.value==="1");
    assert.equal(await quantity.inputValue(),"1");
    await quantity.fill("12");await quantity.press("Tab");await page.waitForFunction(()=>document.querySelector('input[aria-label="Extra chairs quantity"]')?.value==="12",null,{timeout:7000});
    await quantity.fill("0");await quantity.press("Tab");await add.waitFor();
    if(process.env.PHASE5C_SCREENSHOTS&&mode==="rental"&&name==="Chrome"){
     await mkdir(process.env.PHASE5C_SCREENSHOTS,{recursive:true});
     await add.click();
     await page.screenshot({path:`${process.env.PHASE5C_SCREENSHOTS}/checkout-${width}.png`,fullPage:true});
    }
   }

  }catch(error){throw Error(`${name} ${width} ${mode}: ${error.message}`);}
  finally{release();await page.close();}
 }
});
