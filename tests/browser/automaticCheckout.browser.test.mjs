import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {build} from "esbuild";
import {chromium} from "playwright-core";

let server,origin,browser;
before(async()=>{
 const bundle=await build({entryPoints:["tests/browser/checkoutNavigationHarness.tsx"],bundle:true,platform:"browser",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"test"',"process.env":"{}"},outfile:"/tmp/checkout-bundle.js",write:false});
 const css=await readFile("app/globals.css");
 server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles.find(file=>file.path.endsWith(".js")).contents);}
  else if(req.url==="/globals.css"){res.setHeader("content-type","text/css");res.end(css);}
  else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));
 origin="http://127.0.0.1:"+server.address().port;
 browser=await chromium.launch({channel:"chrome",headless:true});
});
after(async()=>{await browser?.close();await new Promise(done=>server?.close(done));});

async function open(width,mode,control={}){
 const page=await browser.newPage({viewport:{width,height:850}});
 const quotes=[],submits=[];
 const requests=[];
 page.on("pageerror",error=>requests.push(error.message));
 await page.route("**/api/**",async route=>{
  const request=route.request(),url=request.url();
  requests.push(url);
  let payload={};
  if(url.includes("/api/checkout")){
   const body=request.postDataJSON();
   if(body.action==="quote"){
    quotes.push(body);
    if(control.failNext){control.failNext=false;await route.fulfill({status:503,json:{error:"Pricing unavailable"}});return;}
    const lifetime=control.lifetime??60000;control.lifetime=60000;
    payload={quoteToken:"test-token",expiresAt:Date.now()+lifetime,subtotalCents:10000,discountCents:0,deliveryFeeCents:0,taxCents:800,totalCents:10800,depositCents:5400,remainingBalanceCents:5400,displayMode:"exclusive"};
   }else {submits.push(body);await route.fulfill({status:409,json:{code:"CHECKOUT_QUOTE_CHANGED",error:"Pricing changed"}});return;}
  }else if(url.includes("/setup-service"))payload={enabled:false,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
  else if(url.includes("/mixed-cart")){
   const body=request.postDataJSON(),lines=(body?.selections??[]).map(line=>({...line,name:line.kind==="package"?"Package":"Table",unitPriceCents:10000,subtotalCents:10000*line.quantity}));
   payload={lines,rentalSubtotalCents:10000,addonSubtotalCents:0,discountCents:0,totalCents:10000,available:true,issues:[],eligibleAddons:[],equipment:[{inventoryItemId:"20000000-0000-4000-8000-000000000001",quantity:1}]};
  }else if(url.includes("/customer-addons"))payload={addons:[],themedBanners:[],generatorAvailability:"not_configured",electrical:{items:[],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};
  else if(url.includes("/rental-availability"))payload={availability:{"20000000-0000-4000-8000-000000000001":50},bufferMinutes:0};
  else if(url.includes("/rental-prices"))payload={prices:[{rentalItemId:"20000000-0000-4000-8000-000000000001",baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000}]};
  else if(url.includes("smart-upsells"))payload={categories:[],available:[]};
  await route.fulfill({json:payload});
 });
 await page.goto(origin+"/?mode="+mode);
 try{await page.getByRole("button",{name:mode==="rental"?"Continue to checkout":"Continue with package booking",exact:true}).first().click({timeout:7000});}
 catch(error){const text=await page.locator("body").innerText();await page.close();throw Error(error.message+"\n"+text.slice(-3500)+"\n"+requests.join("\n"));}
 for(const [name,value] of Object.entries({firstName:"Alex",lastName:"Smith",email:"alex@example.com",phone:"4805550123",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
  await page.locator('input[name="'+name+'"]').fill(value);
 return {page,quotes,submits};
}

test("automatic checkout pricing and renewed consent across layouts and cart types",async()=>{
 for(const width of [375,390,430,1280])for(const mode of ["rental","furniture","mixed","christmas"]){
  let f;
  try{
   f=await open(width,mode);
   const {page,quotes,submits}=f;
   const agreement=page.locator('input[name="agreementAccepted"]');
   await agreement.waitFor({state:"visible"});
   await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled,{},{timeout:15000});
   assert.equal(quotes.length,1);
   assert.equal(await page.getByRole("button",{name:/Review final pricing/i}).count(),0);
   assert.equal(await page.getByRole("button",{name:/Pay \$54\.00 & Reserve Now/}).count(),1);
   await agreement.check();
   await page.locator('input[name="address"]').fill("456 Main Street");
   await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled,{},{timeout:15000});
   assert.equal(await agreement.isChecked(),false);
   assert.ok(quotes.length>=2);
   await agreement.check();
   await page.getByRole("button",{name:/Pay \$54\.00 & Reserve Now/}).evaluate(el=>{el.click();el.click();});
   await page.getByText("Pricing changed",{exact:false}).first().waitFor();
   assert.equal(submits.length,1);
   assert.equal(await agreement.isChecked(),false);
  }catch(error){throw Error(width+"px "+mode+": "+error.message);}
  finally{await f?.page.close();}
 }
});

test("unrelated edits, rapid changes, recovery and expiration",async()=>{
 const control={};
 const {page,quotes}=await open(390,"rental",control);
 const agreement=page.locator('input[name="agreementAccepted"]');
 try{
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled);
  await page.locator(".rental-event-notes summary").click();
  await page.locator('textarea[name="notes"]').fill("Gate code");
  await page.waitForTimeout(800);
  assert.equal(quotes.length,1);
  await agreement.check();
  control.failNext=true;
  for(const address of ["1 Main","12 Main","123 Main"])await page.locator('input[name="address"]').fill(address);
  await page.getByRole("button",{name:"Retry pricing"}).waitFor();
  assert.equal(quotes.length,2);
  assert.equal(await agreement.isChecked(),false);
  control.lifetime=2200;
  await page.getByRole("button",{name:"Retry pricing"}).click();
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled);
  await agreement.check();
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.checked,{},{timeout:10000});
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled,{},{timeout:10000});
  assert.equal(quotes.length,4);
 }finally{await page.close();}
});
