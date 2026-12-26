import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {build} from "esbuild";
import {chromium} from "playwright-core";
import {PGlite} from "@electric-sql/pglite";

let server,origin,browser,seedDb,finance;
before(async()=>{
 seedDb=new PGlite();
 await seedDb.exec(await readFile("tests/fixtures/checkoutConsentSeed.sql","utf8"));
 const engine=await build({stdin:{contents:'export {calculateMixedCheckoutFinance} from "./lib/mixedCheckoutFinance.ts"; export {checkoutQuoteFingerprint} from "./lib/checkoutQuoteToken.ts";',resolveDir:process.cwd()},bundle:true,platform:"node",format:"esm",write:false});
 finance=await import("data:text/javascript;base64,"+Buffer.from(engine.outputFiles[0].contents).toString("base64"));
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
after(async()=>{await browser?.close();await new Promise(done=>server?.close(done));await seedDb?.close();});

async function seededQuote(body,mode){
 const config=(await seedDb.query("select * from checkout_seed_settings where id=$1",[mode])).rows[0];
 const selections=body.selections??(body.items??[]).map(item=>({id:item.inventoryItemId,quantity:item.quantity,kind:"rental"}));
 const lines=[];
 for(const selection of selections){
  const item=(await seedDb.query("select * from checkout_seed_items where id=$1 and kind=$2",[selection.id,selection.kind])).rows[0];
  assert.ok(item,"checkout selection must exist in the seed");
  const unit=mode==="free"?0:body.offer==="christmas"?item.christmas_cents:item.price_cents;
  lines.push({id:item.kind+":"+item.id,amountCents:unit*selection.quantity,taxable:true});
 }
 const settings={taxEnabled:true,calculationMethod:"manual",manualTaxRateBasisPoints:config.tax_basis_points,displayMode:"exclusive",defaultInvoiceItemTaxable:true};
 const result=await finance.calculateMixedCheckoutFinance({lines,delivery:{id:"delivery",amountCents:0,taxable:false},discountCents:0,discountIncludesDelivery:false,settings,exempt:false,depositPercent:config.deposit_percent},async()=>{throw Error("Unexpected tax provider");});
 const {subtotalCents,discountCents,deliveryFeeCents,taxCents,totalCents,depositCents,remainingBalanceCents}=result;
 return {subtotalCents,discountCents,deliveryFeeCents,taxCents,totalCents,depositCents,remainingBalanceCents,displayMode:"exclusive",setupFeeCents:0,
  consentTermsKey:finance.checkoutQuoteFingerprint({lines,settings,depositPercent:config.deposit_percent,offer:body.offer}),quoteToken:"seed-quote",expiresAt:Date.now()+60000};
}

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
    payload=control.seeded?await seededQuote(body,control.seeded):control.setup?{quoteToken:"setup-token",consentTermsKey:"setup-terms",expiresAt:Date.now()+lifetime,subtotalCents:10000+(body.setupSelected?1500:0),setupFeeCents:body.setupSelected?1500:0,discountCents:0,deliveryFeeCents:0,taxCents:800+(body.setupSelected?120:0),totalCents:10800+(body.setupSelected?1620:0),depositCents:5400,remainingBalanceCents:5400+(body.setupSelected?1620:0),displayMode:"exclusive"}:{quoteToken:"test-token",consentTermsKey:control.termsKey??"terms-1",expiresAt:Date.now()+lifetime,subtotalCents:10000,discountCents:0,deliveryFeeCents:0,taxCents:800,totalCents:10800,depositCents:5400,remainingBalanceCents:5400,displayMode:"exclusive"};
   }else {submits.push(body);if(control.seeded||control.setup){await route.fulfill({json:{url:origin+"/payment",paymentMode:["deferred","free"].includes(control.seeded)?"invoice_later":"online",bookingId:"seed-booking",bookingNumber:"1",totalCents:body.acceptedTotalCents}});return;}await route.fulfill({status:409,json:{code:"CHECKOUT_QUOTE_CHANGED",error:"Pricing changed"}});return;}
  }else if(url.includes("/setup-service/quote")&&control.setup){
   const body=request.postDataJSON(),item="20000000-0000-4000-8000-000000000001",selected=body.selectedProductIds?.includes(item)??false;
   payload={enabled:true,eligible:selected,feeCents:selected?1500:0,selectedProducts:selected?[{inventoryItemId:item,quantity:1,unitRateCents:300}]:[],eligibleProducts:[{inventoryItemId:item,quantity:1,unitRateCents:300}],minimumChargeAdjustmentCents:selected?1200:0};
  }else if(url.includes("/setup-service"))payload=control.setup?{enabled:true,allowPackageSetup:true,perProductSelectionEnabled:true,minimumChargeCents:1500,name:"Setup and teardown",standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true}:{enabled:false,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
  else if(url.includes("/mixed-cart")){
   const body=request.postDataJSON(),lines=(body?.selections??[]).map(line=>({...line,name:line.kind==="package"?"Package":"Table",unitPriceCents:10000,subtotalCents:10000*line.quantity}));
   payload={lines,rentalSubtotalCents:10000,addonSubtotalCents:0,discountCents:0,totalCents:10000,available:true,issues:[],eligibleAddons:[],equipment:[{inventoryItemId:"20000000-0000-4000-8000-000000000001",quantity:1}]};
  }else if(url.includes("/customer-addons"))payload={addons:[],themedBanners:[],generatorAvailability:"not_configured",electrical:{items:[],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};
  else if(url.includes("/rental-availability"))payload={availability:{"20000000-0000-4000-8000-000000000001":50},bufferMinutes:0};
  else if(url.includes("/rental-prices"))payload={prices:[{rentalItemId:"20000000-0000-4000-8000-000000000001",baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000}]};
  else if(url.includes("smart-upsells"))payload={categories:[],available:[]};
  await route.fulfill({json:payload});
 });
 const percent={deposit:50,full:100,deferred:0,free:0}[control.seeded];
 await page.goto(origin+"/?mode="+mode+(control.seeded?"&deposit="+percent+"&offline="+(control.seeded==="deferred"?"1":"0"):""));
 try{await page.getByRole("button",{name:mode==="rental"?"Continue to checkout":"Continue with package booking",exact:true}).first().click({timeout:7000});}
 catch(error){const text=await page.locator("body").innerText();await page.close();throw Error(error.message+"\n"+text.slice(-3500)+"\n"+requests.join("\n"));}
 for(const [name,value] of Object.entries({firstName:"Alex",lastName:"Smith",email:"alex@example.com",phone:"4805550123",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
  await page.locator('input[name="'+name+'"]').fill(value);
 return {page,quotes,submits,requests};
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
   assert.equal(await page.locator('input[name="city"]').inputValue(),"");
   assert.equal(await page.locator('input[name="zipCode"]').inputValue(),"");
   assert.equal(await agreement.isChecked(),false);
   assert.equal(await page.getByRole("button",{name:/Reserve Now|Updating pricing/}).isDisabled(),true);
   await page.locator('input[name="city"]').fill("Mesa");
   await page.locator('input[name="zipCode"]').fill("85201");
   await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled,{},{timeout:15000});
   assert.equal(await agreement.isChecked(),false);
   assert.ok(quotes.length>=2);
   await agreement.check();
   await page.getByRole("button",{name:/Pay \$54\.00 & Reserve Now/}).evaluate(el=>{el.click();el.click();});
   await page.getByText("Pricing changed",{exact:false}).first().waitFor();
   await page.waitForFunction(()=>document.querySelector('input[name="agreementAccepted"]')?.checked===false);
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
  assert.equal(await agreement.isChecked(),false);
  await page.locator('input[name="city"]').fill("Mesa");
  await page.locator('input[name="zipCode"]').fill("85201");
  await page.getByRole("button",{name:"Retry pricing"}).waitFor();
  assert.equal(quotes.length,2);
  assert.equal(await agreement.isChecked(),false);
  control.termsKey="terms-2";
  control.lifetime=2200;
  await page.getByRole("button",{name:"Retry pricing"}).click();
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled);
  await agreement.check();
  control.termsKey="terms-3";
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.checked,{},{timeout:10000});
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled,{},{timeout:10000});
  assert.equal(quotes.length,4);
 }finally{await page.close();}
});

test("seeded financial checkout supports consent and payment across carts and payment terms",async()=>{
 for(const width of [390,1280])for(const mode of ["rental","furniture","mixed","christmas"])for(const payment of ["deposit","full","deferred","free"]){
  let f;
  try{
   f=await open(width,mode,{seeded:payment});
   const {page,quotes,submits}=f,agreement=page.locator('input[name="agreementAccepted"]');
   await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled,{},{timeout:15000});
   await agreement.check();
   assert.equal(await agreement.isChecked(),true);
   assert.equal(quotes.length,1,"acceptance must not request another quote");
   const button=page.getByRole("button",{name:/Reserve Now/});
   assert.equal(await button.isEnabled(),true);
   await button.click();
   if(["deferred","free"].includes(payment))await page.getByText("Your reservation is confirmed").waitFor({timeout:10000});
   else await page.waitForURL("**/payment",{timeout:10000});
   assert.equal(submits.length,1);
   assert.equal(submits[0].acceptedDepositCents===0,["deferred","free"].includes(payment));
  }catch(error){throw Error(`${width}px ${mode} ${payment}: ${error.message}`);}
  finally{await f?.page.close();}
 }
});

test("a refreshed seeded quote preserves consent until its financial terms change",async()=>{
 const {page,quotes}=await open(390,"mixed",{seeded:"deposit"});
 const agreement=page.locator('input[name="agreementAccepted"]');
 try{
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled);
  await agreement.check();
  await page.locator('input[name="email"]').fill("another@example.com");
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled);
  assert.equal(quotes.length,2);
  assert.equal(await agreement.isChecked(),true);
  await seedDb.query("update checkout_seed_items set price_cents=price_cents+100 where kind='rental'");
  await page.locator('input[name="email"]').fill("third@example.com");
  await page.waitForFunction(()=>!document.querySelector('input[name="agreementAccepted"]')?.disabled);
  assert.equal(quotes.length,3);
  assert.equal(await agreement.isChecked(),false);
  assert.equal(await page.getByRole("button",{name:/Reserve Now/}).isDisabled(),true);
 }finally{
  await seedDb.query("update checkout_seed_items set price_cents=1000 where kind='rental'");
  await page.close();
 }
});

test("package setup selection persists through pricing refresh and checkout on mobile and desktop",async()=>{
 for(const width of [390,1280]){
  const {page,quotes,submits,requests}=await open(width,"furniture",{setup:true});
  try{
   const setup=page.locator('fieldset.rental-setup-pricing input[type="checkbox"]').first();
   await setup.waitFor({state:"visible"});
   await setup.check();
   await page.waitForTimeout(600);
   await setup.waitFor({state:"visible"});
   assert.equal(await setup.isChecked(),true);
   for(const [name,value] of Object.entries({firstName:"Alex",lastName:"Smith",email:"alex@example.com",phone:"4805550123",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
    await page.locator('input[name="'+name+'"]').fill(value);
   await page.waitForFunction(()=>document.querySelector('input[name="agreementAccepted"]')!==null&&document.body.textContent?.includes("$124.20"),{},{timeout:15000});
   assert.ok(quotes.some(quote=>quote.setupSelected===true&&quote.setupProductIds?.length===1));
   await page.reload();
   await page.getByRole("button",{name:"Continue with package booking",exact:true}).first().click();
   await setup.waitFor({state:"visible"});
   assert.equal(await setup.isChecked(),true,"hydration must preserve package setup");
   for(const [name,value] of Object.entries({firstName:"Alex",lastName:"Smith",email:"alex@example.com",phone:"4805550123",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
    await page.locator('input[name="'+name+'"]').fill(value);
   await page.waitForFunction(()=>document.body.textContent?.includes("$124.20"),{},{timeout:15000});
   await page.locator('input[name="agreementAccepted"]').check();
   await page.getByRole("button",{name:/Reserve Now/}).click();
   await page.waitForURL("**/payment",{timeout:10000});
   assert.equal(submits.length,1);
   assert.equal(submits[0].setupSelected,true);
   assert.equal(submits[0].acceptedTotalCents,12420);
   assert.equal(submits[0].acceptedDepositCents,5400);
  }catch(error){throw Error(`${width}px: ${error.message}\n${(await page.locator("body").innerText()).slice(-2000)}\n${requests.join("\n")}`);}
  finally{await page.close();}
 }
});
