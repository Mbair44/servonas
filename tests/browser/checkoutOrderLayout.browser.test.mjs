import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {build} from "esbuild";
import {chromium,webkit} from "playwright-core";
import {PGlite} from "@electric-sql/pglite";

let server,origin,db,finance,bundleBytes=0,browsers=[];
const rentalId="20000000-0000-4000-8000-000000000001";
const addon={id:"30000000-0000-4000-8000-000000000001",name:"Table covers",description:null,imageUrl:null,unitPriceCents:500,maxQuantity:3};
before(async()=>{
 db=new PGlite();
 await db.exec(await readFile("tests/fixtures/checkoutConsentSeed.sql","utf8"));
 const engine=await build({stdin:{contents:'export {calculateMixedCheckoutFinance} from "./lib/mixedCheckoutFinance.ts"; export {checkoutOrderSummary,rentalOrderSummaryLines} from "./lib/checkoutOrderSummary.ts";',resolveDir:process.cwd()},bundle:true,platform:"node",format:"esm",write:false});
 finance=await import("data:text/javascript;base64,"+Buffer.from(engine.outputFiles[0].contents).toString("base64"));
 const baseline=process.env.CHECKOUT_BASELINE_COMPONENT;
 const baselinePanel=process.env.CHECKOUT_BASELINE_PANEL;
 const baselineDir=process.env.CHECKOUT_PHASE5_BASELINE_DIR;
 const bundle=await build({entryPoints:["tests/browser/checkoutNavigationHarness.tsx"],bundle:true,platform:"browser",format:"iife",jsx:"automatic",
  define:{"process.env.NODE_ENV":'"test"',"process.env":"{}"},write:false,outfile:"/tmp/checkout-layout.js",
  plugins:baseline||baselinePanel||baselineDir?[{name:"baseline",setup(build){
   const phase5bBaseline=process.env.CHECKOUT_PHASE5B_BASELINE_DIR;
   if(phase5bBaseline)build.onLoad({filter:/(useAutomaticCheckoutQuote\.ts|RentalPricingFooter\.tsx)$/},async args=>({contents:await readFile(phase5bBaseline+"/"+args.path.split("/").at(-1),"utf8"),loader:args.path.endsWith(".tsx")?"tsx":"ts",resolveDir:process.cwd()+"/components"}));
   if(baselineDir)build.onLoad({filter:/(PartyRentalBookingClient|CustomerThemedBannerPicker|CustomerCatalogAddonPicker)\.tsx$/},async args=>({contents:await readFile(baselineDir+"/"+args.path.split("/").at(-1),"utf8"),loader:"tsx",resolveDir:process.cwd()+"/components"}));
   if(baseline)build.onLoad({filter:/PartyRentalBookingClient\.tsx$/},async()=>({contents:await readFile(baseline,"utf8"),loader:"tsx",resolveDir:process.cwd()+"/components"}));
   if(baselinePanel)build.onLoad({filter:/CheckoutOrderPanel\.tsx$/},async()=>({contents:await readFile(baselinePanel,"utf8"),loader:"tsx",resolveDir:process.cwd()+"/components"}));
  }}]:[]});
 bundleBytes=bundle.outputFiles[0].contents.length;
 const css=await readFile(process.env.CHECKOUT_BASELINE_CSS??(baselineDir?baselineDir+"/globals.css":"app/globals.css"));
 server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles[0].contents);}
  else if(req.url==="/globals.css"){res.setHeader("content-type","text/css");res.end(css);}
  else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));origin="http://127.0.0.1:"+server.address().port;
 for(const [name,engine,options] of [["Chrome",chromium,{channel:"chrome"}],["WebKit",webkit,{}]]){
  try{browsers.push([name,await engine.launch({headless:true,...options})]);}
  catch(error){if(process.env.CHECKOUT_REQUIRE_BROWSERS==="1")throw error;console.warn(name+" unavailable");}
 }
 assert.ok(browsers.length);
});
after(async()=>{for(const [,browser] of browsers)await browser.close();await new Promise(done=>server?.close(done));await db?.close();});

async function quote(body,payment){
 const settings=(await db.query("select * from checkout_seed_settings where id=$1",[payment])).rows[0];
 const selections=body.selections??(body.items??[]).map(item=>({id:item.inventoryItemId,quantity:item.quantity,kind:"rental"}));
 const lines=[],display=[];
 if(!body.selections)for(const selected of body.customerCatalogAddons??[])selections.push({id:selected.catalogId,quantity:selected.quantity,kind:"addon"});
 for(const selection of selections){
  if(selection.kind==="addon"){
   const amountCents=addon.unitPriceCents*selection.quantity;
   lines.push({id:"addon:"+selection.id,amountCents,taxable:true,discountEligible:false});
   display.push({id:"addon:"+selection.id,kind:"accessory",name:addon.name,quantity:selection.quantity,amountCents});continue;
  }
  const item=(await db.query("select * from checkout_seed_items where id=$1 and kind=$2",[selection.id,selection.kind])).rows[0];
  assert.ok(item);
  const amountCents=(payment==="free"?0:body.offer==="christmas"?item.christmas_cents:item.price_cents)*selection.quantity;
  lines.push({id:selection.kind+":"+item.id,amountCents,taxable:true});
  display.push({id:selection.kind+":"+item.id,kind:selection.kind,name:selection.kind==="package"?"Rental package":"Table",quantity:selection.quantity,amountCents});
 }
 if(body.setupSelected){
  lines.push({id:"setup",amountCents:1500,taxable:true,discountEligible:false});
  display.push({id:"setup",kind:"setup",name:"Setup and teardown",quantity:1,amountCents:1500});
 }
 const discountCents=body.promoCode&&payment!=="free"?100:0;
 const result=await finance.calculateMixedCheckoutFinance({lines,delivery:{id:"delivery",amountCents:payment==="free"?0:200,taxable:false},
  discountCents,discountIncludesDelivery:false,settings:{taxEnabled:true,calculationMethod:"manual",manualTaxRateBasisPoints:settings.tax_basis_points,displayMode:"exclusive",defaultInvoiceItemTaxable:true},exempt:false,depositPercent:settings.deposit_percent},async()=>{throw Error("unexpected provider");});
 const paymentMode=settings.deposit_percent===0?{kind:"invoice_later"}:settings.deposit_percent===100?{kind:"full_payment"}:{kind:"percentage_deposit",percent:settings.deposit_percent};
 return {...result,displayMode:"exclusive",quoteToken:"local-token",expiresAt:Date.now()+60000,
  consentTermsKey:JSON.stringify([result.totalCents,result.depositCents,display]),orderSummary:finance.checkoutOrderSummary(display,result.subtotalCents,body.promoCode||null,paymentMode)};
}
async function open(browser,width,mode,payment="deposit",keyboard=false,visual=false){
 const page=await browser.newPage({viewport:{width,height:850},reducedMotion:"reduce"});
 const quotes=[],submits=[],requests=[];let delay=0,phase="load";
 page.on("request",request=>{const url=new URL(request.url());if(url.pathname.startsWith("/api/"))requests.push({phase,path:url.pathname});});
 if(keyboard)await page.addInitScript(()=>{
  const viewport=new EventTarget();Object.assign(viewport,{height:850,offsetTop:0});
  Object.defineProperty(window,"visualViewport",{value:viewport,configurable:true});
  window.setKeyboardHeight=height=>{viewport.height=height;viewport.dispatchEvent(new Event("resize"));};
 });
 await page.route("**/api/**",async route=>{
  const request=route.request(),url=request.url();let result={};
  if(url.includes("/api/checkout/promo")){
   result=request.postDataJSON()?.code==="BAD"?{error:"This promo code is not available."}:{code:"SAVE",name:"Save",discountCents:100,totalCents:1100};
   if(request.postDataJSON()?.code==="BAD")return route.fulfill({status:400,json:result});
  }else if(url.includes("/api/checkout")){
   const body=request.postDataJSON();
   if(body.action==="quote"){quotes.push(body);if(delay)await new Promise(done=>setTimeout(done,delay));result=await quote(body,payment);}
   else{submits.push(body);result={url:origin+"/payment?amount="+body.acceptedDepositCents,paymentMode:["deferred","free"].includes(payment)?"invoice_later":"online",bookingId:"local",bookingNumber:"1"};}
  }else if(url.includes("/setup-service/quote"))result={eligible:true,feeCents:1500};
  else if(url.includes("/setup-service"))result={enabled:true,name:"Setup and teardown",allowPackageSetup:true,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
  else if(url.includes("/customer-addons"))result={addons:[addon],themedBanners:visual&&request.postDataJSON()?.startTime!=="10:00"?[{id:"banner-1",inventoryItemId:rentalId,name:"Birthday banner",description:"Happy birthday theme",imageUrl:null,unitPriceCents:1200}]:[],generatorAvailability:"not_configured",electrical:{items:visual?[{id:rentalId,name:"Table",quantity:1,state:"nonpowered",devices:[],customerInstructions:null}]:[],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};
  else if(url.includes("/mixed-cart")){
   const body=request.postDataJSON(),lines=(body.selections??[]).map(line=>({...line,name:line.kind==="package"?"Package":"Table",unitPriceCents:line.kind==="package"?10000:line.kind==="addon"?500:1000,subtotalCents:(line.kind==="package"?10000:line.kind==="addon"?500:1000)*line.quantity}));
   const rentalSubtotalCents=lines.filter(l=>l.kind!=="addon").reduce((s,l)=>s+l.unitPriceCents*l.quantity,0),addonSubtotalCents=lines.filter(l=>l.kind==="addon").reduce((s,l)=>s+l.unitPriceCents*l.quantity,0);
   const discountCents=body.promoCode?100:0;
   result={lines,rentalSubtotalCents,addonSubtotalCents,discountCents,totalCents:rentalSubtotalCents+addonSubtotalCents-discountCents,available:true,issues:[],eligibleAddons:[addon],equipment:[{inventoryItemId:rentalId,quantity:1}]};
  }else if(url.includes("/rental-prices"))result={prices:request.postDataJSON().itemIds.map(id=>({rentalItemId:id,baseUnitPriceCents:id===rentalId?1000:500,additionalDayUnitPriceCents:id===rentalId?1000:500,rentalDays:1,totalUnitPriceCents:id===rentalId?1000:500}))};
  else if(url.includes("/rental-availability"))result={availability:{[rentalId]:50,"20000000-0000-4000-8000-000000000002":50},bufferMinutes:0};
  else if(url.includes("smart-upsells"))result={categories:[],available:[]};
  await route.fulfill({json:result});
 });
 const percent={deposit:50,full:100,deferred:0,free:0}[payment];
 const loadStart=performance.now();
 await page.goto(origin+"/?mode="+mode+"&deposit="+percent+(payment==="deferred"?"&offline=1":"")+(visual?"&visual=1":"")+(process.env.CHECKOUT_PHASE5_BASELINE_DIR?"&before=1":""));
 const loadMs=performance.now()-loadStart;phase="navigate";const navigationStart=performance.now();
 await page.getByRole("button",{name:mode==="rental"?"Continue to checkout":"Continue with package booking",exact:true}).first().click({timeout:15000});
 const navigationMs=performance.now()-navigationStart;phase="checkout";
 return {page,quotes,submits,requests,metrics:{loadMs,navigationMs},setDelay:value=>{delay=value;}};
}
async function fill(page){
 for(const [name,value] of Object.entries({firstName:"Alex",lastName:"Smith",email:"alex@example.com",phone:"4805550123",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
  await page.locator('input[name="'+name+'"]').fill(value);
}
// WebKit can finish a scroll after a click has been dispatched, especially with
// the fixed payment bar visible. Center the real target before interacting.
async function settleTarget(locator){
 await locator.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
 await locator.page().evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
}
async function acceptTerms(page){
 const label=page.locator('.rental-checkout-agreement:has(input[name="agreementAccepted"]) > span');
 await settleTarget(label);
 await label.click();
 await page.waitForFunction(()=>document.querySelector('input[name="agreementAccepted"]')?.checked===true);
}
async function ready(page){await page.waitForFunction(()=>Boolean(document.querySelector('input[name="agreementAccepted"]:not(:disabled)')),{}, {timeout:30000});}

test("package deposit and full payment on mobile and desktop",async()=>{
 for(const [name,browser] of browsers)for(const width of [390,1280])for(const payment of ["deposit","full"]){
  const {page,submits}=await open(browser,width,"furniture",payment);
  try{
   await fill(page);await ready(page);
   if(width<1000)await page.getByRole("button",{name:"Order details",exact:true}).click();
   await acceptTerms(page);
   await page.getByRole("button",{name:/Reserve Now/}).click();
   await page.waitForURL("**/payment?amount=*");
   assert.equal(submits.length,1);
   assert.equal(new URL(page.url()).searchParams.get("amount"),String(submits[0].acceptedDepositCents));
   if(payment==="full")assert.equal(submits[0].acceptedDepositCents,submits[0].acceptedTotalCents);
  }catch(error){throw Error(`${name} ${width} ${payment}: ${error.stack}`);}
  finally{await page.close();}
 }
});

test("responsive checkout and payment modes across browsers, widths and booking flows",async()=>{
 for(const [name,browser] of browsers)for(const [index,width] of [375,390,430,768,1024,1280,1440].entries())for(const [flow,mode] of ["rental","furniture","mixed","christmas"].entries()){
  const payment=["deposit","full","deferred","free"][(index+flow)%4];let fixture;
  try{
   fixture=await open(browser,width,mode,payment);const {page,submits}=fixture;
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"horizontal overflow");
   await page.getByRole("button",{name:"Reserve Now"}).click();
   assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("name")),"firstName","guide to required field");
   await fill(page);await ready(page);
   const panel=page.locator(".checkout-order-panel"),bar=page.locator(".checkout-submit-bar");
   assert.equal(await panel.evaluate(el=>getComputedStyle(el).position),width>=1000?"sticky":"static");
   assert.equal(await bar.evaluate(el=>getComputedStyle(el).position),width>=1000?"static":"fixed");
   if(width<1000){
    await page.getByRole("button",{name:"Order details",exact:true}).click();
    assert.equal(await page.locator("#checkout-order-details").isVisible(),true);
   }
   assert.ok(await page.getByText("Total booking amount",{exact:true}).isVisible());
   await acceptTerms(page);
   await page.getByRole("button",{name:/Reserve Now/}).click();
   if(["deferred","free"].includes(payment))await page.getByText("Your reservation is confirmed").waitFor();
   else await page.waitForURL("**/payment?amount=*");
   assert.equal(submits.length,1);
   assert.equal(submits[0].acceptedDepositCents===0,["deferred","free"].includes(payment));
   if(!["deferred","free"].includes(payment))assert.equal(new URL(page.url()).searchParams.get("amount"),String(submits[0].acceptedDepositCents));
  }catch(error){throw Error(`${name} ${width} ${mode} ${payment}: ${error.stack}`);}
  finally{await fixture?.page.close();}
 }
});

test("itemization updates, stale payment is blocked, and contact and consent survive refresh",async()=>{
 for(const [,browser] of browsers){
  const {page,quotes,setDelay}=await open(browser,390,"rental");
  try{
   await fill(page);await ready(page);
   await acceptTerms(page);
   await page.getByRole("button",{name:"Add Table covers"}).click();
   await ready(page);
   await page.getByRole("button",{name:"Order details",exact:true}).click();
   await page.getByText("Table covers × 1",{exact:true}).waitFor({timeout:10000});
   assert.equal(await page.locator('input[name="agreementAccepted"]').isChecked(),false);
   setDelay(1200);
   await page.locator('input[name="address"]').fill("456 Main Street");
   assert.equal(await page.locator('input[name="agreementAccepted"]').isChecked(),false);
   assert.equal(await page.locator('input[name="city"]').inputValue(),"");
   assert.equal(await page.locator('input[name="zipCode"]').inputValue(),"");
   assert.equal(await page.getByRole("button",{name:/Reserve Now|Updating pricing/}).isDisabled(),true);
   assert.equal(await page.getByText("Total booking amount",{exact:true}).count(),0);
   assert.ok(await page.getByText("Table covers × 1",{exact:true}).isVisible());
   await page.locator('input[name="city"]').fill("Mesa");
   await page.locator('input[name="zipCode"]').fill("85201");
   await page.getByText("Updating pricing…",{exact:true}).first().waitFor();
   await ready(page);
   assert.equal(await page.locator('input[name="firstName"]').inputValue(),"Alex");
   assert.ok(quotes.length>=3);
   await acceptTerms(page);
   const notes=page.locator(".rental-event-notes summary");
   await settleTarget(notes);await notes.click();
   await page.locator(".rental-event-notes[open]").waitFor();
   await page.locator('textarea[name="notes"]').fill("Gate code");
   assert.equal(await page.locator('input[name="agreementAccepted"]').isChecked(),true);
  }finally{await page.close();}
 }
});

test("mobile visual viewport keyboard keeps payment bar above the keyboard",async()=>{
 for(const [,browser] of browsers){
  const {page}=await open(browser,390,"rental","deposit",true);
  try{
   await page.locator('input[name="firstName"]').focus();
   await page.evaluate(()=>window.setKeyboardHeight(500));
   const bar=page.locator(".checkout-submit-bar");
   await page.locator(".keyboard-open").waitFor();
   assert.equal(await bar.evaluate(el=>getComputedStyle(el).position),"fixed");
   assert.equal(await bar.evaluate(el=>getComputedStyle(el).bottom),"350px");
   await page.evaluate(()=>window.setKeyboardHeight(850));
   await page.locator(".keyboard-open").waitFor({state:"detached"});
  }finally{await page.close();}
 }
});

test("capture checkout summary screenshots",async()=>{
 const dir=process.env.CHECKOUT_SCREENSHOT_DIR;if(!dir)return;
 await mkdir(dir,{recursive:true});
 for(const width of [390,1280]){
  const {page}=await open(browsers[0][1],width,"mixed");
  try{
   await fill(page);await ready(page);
   await acceptTerms(page);
   if(process.env.CHECKOUT_BASELINE_COMPONENT){
    await page.locator(".selected-summary").evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+scrollY-90,behavior:"instant"}));
   }else if(width<1000){
    await page.getByRole("button",{name:"Order details",exact:true}).click();
    await page.locator(".checkout-order-panel").evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+scrollY-90,behavior:"instant"}));
   }else{
    await page.locator(".checkout-layout").evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+scrollY-90,behavior:"instant"}));
   }
   await page.waitForTimeout(250);
   await page.screenshot({path:`${dir}/checkout-${width}.png`});
  }finally{await page.close();}
 }
});

test("initial cart is visible without contact details and final totals wait for a quote",async()=>{
 for(const [name,browser] of browsers)for(const width of [390,1280])for(const mode of ["rental","furniture","mixed","christmas"]){
  const {page,quotes}=await open(browser,width,mode);
  try{
   const panel=page.getByRole("complementary",{name:"Order summary"});
   await panel.waitFor();
   assert.equal(await panel.getByText("Total booking amount",{exact:true}).count(),0);
   assert.equal(await panel.getByText("Remaining balance",{exact:true}).count(),0);
   assert.equal(await panel.getByText("Due today",{exact:true}).count(),0);
   assert.equal(await panel.getByText("Pending",{exact:true}).count(),0);
   assert.ok(await panel.getByText(/package|Table/i).first().isVisible());
   if(mode!=="christmas")assert.ok(await panel.getByText("Subtotal",{exact:true}).isVisible());
   assert.equal(quotes.length,0);
   await fill(page);await ready(page);
   if(width<1000)await page.getByRole("button",{name:"Order details",exact:true}).click();
   await panel.getByText("Total booking amount",{exact:true}).waitFor();
   assert.ok(await panel.getByText("Due today",{exact:true}).isVisible());
  }catch(error){throw Error(name+" "+width+" "+mode+": "+error.stack);}
  finally{await page.close();}
 }
});

test("initial checkout screenshots",async()=>{
 const dir=process.env.CHECKOUT_INITIAL_SCREENSHOT_DIR;if(!dir)return;
 await mkdir(dir,{recursive:true});
 for(const width of [390,1280]){
  const {page}=await open(browsers[0][1],width,"mixed");
  try{
   const panel=page.getByRole("complementary",{name:"Order summary"});
   await panel.waitFor();
   if(process.env.CHECKOUT_BASELINE_PANEL){
    if(width<1000)await page.getByRole("button",{name:"Show details"}).click();
    await panel.evaluate(el=>el.scrollIntoView({block:"start",behavior:"instant"}));
   }else await panel.evaluate(el=>window.scrollTo({top:Math.max(0,el.getBoundingClientRect().top+scrollY-90),behavior:"instant"}));
   await page.screenshot({path:dir+"/initial-"+width+".png"});
  }finally{await page.close();}
 }
});

test("validated discounts appear in the cart before final pricing",async()=>{
 for(const [,browser] of browsers)for(const mode of ["rental","mixed"]){
  const {page}=await open(browser,390,mode);
  try{
   if(process.env.CHECKOUT_PHASE5_BASELINE_DIR)await page.getByRole("button",{name:"Remove",exact:true}).click();
   await page.getByRole("textbox",{name:"Promo code"}).fill("SAVE");
   await page.getByRole("button",{name:"Apply",exact:true}).click();
   const panel=page.getByRole("complementary",{name:"Order summary"});
   await panel.getByText(/Discount/).waitFor();
   assert.ok(await panel.getByText("−$1.00",{exact:true}).isVisible());
   assert.equal(await panel.getByText("Total booking amount",{exact:true}).count(),0);
  }finally{await page.close();}
 }
});

test("checkout progress and optional banner controls reflect the actual booking state",async()=>{
 for(const [name,browser] of browsers)for(const width of [390,768,1280]){
  const {page,submits}=await open(browser,width,"rental","deferred",false,true);
  try{
   const progress=page.getByRole("navigation",{name:"Booking progress"});
   await progress.getByText("Booking details",{exact:true}).waitFor();
   assert.match(await progress.locator('[aria-current="step"]').innerText(),/Booking details/);
   assert.equal(await progress.getByText("Confirmed",{exact:true}).count(),1);
   assert.equal(await progress.locator('li.complete').count(),1);
   const banner=page.getByRole("radio",{name:/Birthday banner/});
   await banner.waitFor({timeout:8000});
   await page.getByText("Birthday banner",{exact:true}).click();
   assert.ok(await banner.isChecked());
   await page.getByRole("radio",{name:/No thanks/}).check();
   assert.equal(await banner.isChecked(),false);
   await page.getByRole("textbox",{name:"Promo code"}).fill("BAD");
   await page.getByRole("button",{name:"Apply",exact:true}).click();
   await page.getByRole("alert").getByText(/not available/).waitFor();
   if(process.env.CHECKOUT_PHASE5_BASELINE_DIR)await page.getByRole("button",{name:"Remove",exact:true}).click();
   await page.getByRole("textbox",{name:"Promo code"}).fill("SAVE");
   await page.getByRole("button",{name:"Apply",exact:true}).click();
   await page.getByRole("status").getByText(/Discount applied/).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await fill(page);await ready(page);await acceptTerms(page);
   await page.getByRole("button",{name:/Reserve Now/}).click();
   await page.getByText("Your reservation is confirmed").waitFor();
   assert.match(await progress.locator('[aria-current="step"]').innerText(),/Confirmed/);
   assert.equal(submits.length,1);
  }catch(error){throw Error(`${name} ${width}: ${error.stack}`);}
  finally{await page.close();}
 }
});

test("phase 5 presentation screenshots",async()=>{
 const dir=process.env.CHECKOUT_PHASE5_SCREENSHOT_DIR;if(!dir)return;
 await mkdir(dir,{recursive:true});
 for(const width of [390,1280]){
  const {page}=await open(browsers[0][1],width,"rental","deposit",false,true);
  try{
   await page.getByText("Birthday banner",{exact:true}).waitFor();
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:`${dir}/header-${width}.png`});
   await page.locator(".checkout-banner-choice, .rental-upsell-item").filter({hasText:"Birthday banner"}).screenshot({path:`${dir}/banner-${width}.png`});
   await page.getByRole("textbox",{name:"Promo code"}).fill("BAD");
   await page.getByRole("button",{name:"Apply",exact:true}).click();
   await page.getByRole("alert").getByText(/not available/).waitFor();
   await page.locator(".promo-code-box").screenshot({path:`${dir}/notice-error-${width}.png`});
   if(process.env.CHECKOUT_PHASE5_BASELINE_DIR)await page.getByRole("button",{name:"Remove",exact:true}).click();
   await page.getByRole("textbox",{name:"Promo code"}).fill("SAVE");
   await page.getByRole("button",{name:"Apply",exact:true}).click();
   await page.getByRole("status").getByText(/Discount applied|You save/).first().waitFor();
   await page.locator(".promo-code-box").screenshot({path:`${dir}/notice-success-${width}.png`});
   await fill(page);await ready(page);
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:`${dir}/complete-${width}.png`,fullPage:true});
   if(process.env.CHECKOUT_PHASE5_BASELINE_DIR)await page.getByRole("button",{name:"Add",exact:true}).last().click();
   else await page.getByRole("radio",{name:/Birthday banner/}).check();
   await page.getByLabel(/Preferred delivery window/).selectOption("10:00");
   const warning=page.getByText(/no longer compatible with this booking/);
   await warning.waitFor();
   await warning.screenshot({path:`${dir}/warning-${width}.png`});
  }finally{await page.close();}
 }
});


test("compact recommendations and sticky progress remain usable while scrolling",async()=>{
 for(const [name,browser] of browsers)for(const width of [375,768,1280]){
  const {page}=await open(browser,width,"rental","deposit",false,true);
  try{
   const section=page.getByRole("region",{name:"Recommended add-ons"});
   await section.waitFor();
   assert.ok(await section.getByText("Optional",{exact:true}).isVisible());
   assert.equal(await section.getByText("No thanks, continue booking").count(),0);
   const progress=page.getByRole("navigation",{name:"Booking progress"});
   await page.locator('input[name="firstName"]').scrollIntoViewIfNeeded();
   const bounds=await progress.boundingBox();
   assert.ok(bounds&&bounds.y>=-1&&bounds.y<100,`${name} ${width} sticky position ${JSON.stringify(bounds)}`);
   await section.getByRole("button",{name:"Add Extra chairs"}).click();
   await section.getByRole("spinbutton",{name:"Extra chairs quantity"}).waitFor();
   await page.waitForFunction(()=>document.querySelector('input[aria-label="Extra chairs quantity"]')?.value==="1");
   assert.equal(await section.getByRole("spinbutton",{name:"Extra chairs quantity"}).inputValue(),"1");
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const dir=process.env.CHECKOUT_PHASE5B_SCREENSHOT_DIR;
   if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:`${dir}/progress-${name}-${width}.png`});}
  }finally{await page.close();}
 }
});

test("phase 5B recommendation screenshots",async()=>{
 const dir=process.env.CHECKOUT_PHASE5B_SCREENSHOT_DIR;if(!dir)return;
 await mkdir(dir,{recursive:true});
 for(const width of [390,1280]){
  const {page}=await open(browsers[0][1],width,"rental","deposit",false,true);
  try{
   const section=page.locator(".recommended-addons, .rental-upsell-inline").first();await section.waitFor();
   await section.screenshot({path:`${dir}/recommended-${width}.png`});
   await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`${dir}/header-${width}.png`});
  }finally{await page.close();}
 }
});

test("phase 5B local browser benchmark",async()=>{
 const file=process.env.CHECKOUT_PHASE5B_BENCHMARK_FILE;if(!file)return;
 const samples=[];
 for(let i=0;i<6;i++){
  const fixture=await open(browsers[0][1],i===5?390:1280,"rental");
  try{
   const start=performance.now();await fill(fixture.page);await ready(fixture.page);
   const quoteAfterFillMs=performance.now()-start;
   samples.push({network:i===5?"mobile viewport, unthrottled":"desktop, unthrottled",...fixture.metrics,quoteAfterFillMs,
    requests:fixture.requests.reduce((counts,r)=>{counts[r.path]=(counts[r.path]??0)+1;return counts;},{})});
  }finally{await fixture.page.close();}
 }
 await writeFile(file,JSON.stringify({environment:"Local Chrome fixture; API routes intercepted, financial logic uses seeded PostgreSQL. Not production latency.",bundleBytes,samples},null,2)+"\n");
});

test("embedded progress follows the host viewport",async()=>{
 for(const [name,browser] of browsers){
  const page=await browser.newPage({viewport:{width:390,height:850}});
  try{
   await page.route("**/api/**",async route=>{
    const request=route.request(),url=request.url();let result={};
    if(url.includes("/rental-prices"))result={prices:request.postDataJSON().itemIds.map(id=>({rentalItemId:id,baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000}))};
    else if(url.includes("/rental-availability"))result={availability:{[rentalId]:50,"20000000-0000-4000-8000-000000000002":50}};
    else if(url.includes("/setup-service"))result={enabled:false,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
    else if(url.includes("/customer-addons"))result={addons:[],themedBanners:[],generatorAvailability:"not_configured",electrical:{items:[{id:rentalId,name:"Table",quantity:1,state:"nonpowered",devices:[],customerInstructions:null}],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};
    else if(url.includes("smart-upsells"))result={categories:[],available:[]};
    await route.fulfill({json:result});
   });
   await page.goto(origin+"/?host=1");
   const frame=page.frameLocator('iframe[title="Booking"]');
   await frame.getByRole("button",{name:"Continue to checkout",exact:true}).first().click();
   const progress=frame.getByRole("navigation",{name:"Booking progress"});await progress.waitFor();
   const element=page.locator('iframe[title="Booking"]');
   await element.evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY+250,behavior:"instant"}));
   await page.waitForFunction(()=>{
    const frame=document.querySelector("iframe"),doc=frame?.contentDocument;
    const nav=doc?.querySelector(".checkout-progress");
    if(!frame||!nav)return false;
    const offset=Number.parseInt(doc?.documentElement.style.getPropertyValue("--embedded-progress-offset")??"0");
    const top=frame.getBoundingClientRect().top+nav.getBoundingClientRect().top;
    return offset>100&&Math.abs(offset+frame.getBoundingClientRect().top)<2&&top>=-2&&top<30;
   });
   const bounds=await progress.boundingBox();
   assert.ok(bounds&&bounds.y>=-2&&bounds.y<30,`${name}: ${JSON.stringify(bounds)}`);
  }finally{await page.close();}
 }
});

test("direct rental quotes ignore name and phone edits but recheck email",async()=>{
 for(const [,browser] of browsers){
  const {page,quotes}=await open(browser,390,"rental");
  try{
   const first=page.waitForResponse(r=>r.url().endsWith("/api/checkout")&&r.request().method()==="POST");
   for(const [name,value] of Object.entries({email:"alex@example.com",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
    await page.locator(`input[name="${name}"]`).fill(value);
   await first;
   await page.locator('input[name="firstName"]').fill("Alex");
   await page.locator('input[name="lastName"]').fill("Smith");
   await page.locator('input[name="phone"]').fill("4805550123");
   await page.waitForTimeout(650);
   assert.equal(quotes.length,1);
   const second=page.waitForResponse(r=>r.url().endsWith("/api/checkout")&&r.request().method()==="POST");
   await page.locator('input[name="email"]').fill("other@example.com");
   await second;
   assert.equal(quotes.length,2);
  }finally{await page.close();}
 }
});
