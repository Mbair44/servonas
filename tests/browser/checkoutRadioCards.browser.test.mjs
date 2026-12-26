import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile,mkdir} from "node:fs/promises";
import {build} from "esbuild";
import {chromium,webkit} from "playwright-core";

const rentalId="20000000-0000-4000-8000-000000000001";
const generator={id:"30000000-0000-4000-8000-000000000001",name:"Generator",description:null,imageUrl:null,unitPriceCents:12345,maxQuantity:2,isPowerGenerator:true};
const accessory={id:"30000000-0000-4000-8000-000000000002",name:"Table covers",description:null,imageUrl:null,unitPriceCents:500,maxQuantity:3};
let server,origin,browsers=[];
before(async()=>{
 const baseline=process.env.CHECKOUT_BASELINE_COMPONENT;
 const bundle=await build({entryPoints:["tests/browser/checkoutNavigationHarness.tsx"],bundle:true,platform:"browser",format:"iife",jsx:"automatic",
  define:{"process.env.NODE_ENV":'"test"',"process.env":"{}"},write:false,outfile:"/tmp/radio-cards.js",
  plugins:baseline?[{name:"baseline",setup(build){build.onLoad({filter:/PartyRentalBookingClient\.tsx$/},async()=>({contents:await readFile(baseline,"utf8"),loader:"tsx",resolveDir:process.cwd()+"/components"}));}}]:[]});
 const css=await readFile(process.env.CHECKOUT_BASELINE_CSS??"app/globals.css");
 server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles[0].contents);}
  else if(req.url==="/globals.css"){res.setHeader("content-type","text/css");res.end(css);}
  else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));origin="http://127.0.0.1:"+server.address().port;
 for(const [name,engine,options] of [["Chrome",chromium,{channel:"chrome"}],["WebKit",webkit,{}]]){
  try{browsers.push([name,await engine.launch({headless:true,...options})]);}
  catch(error){if(process.env.CHECKOUT_REQUIRE_BROWSERS==="1")throw error;console.warn(name+" unavailable");}
 }
 assert.ok(browsers.length);
});
after(async()=>{for(const [,browser] of browsers)await browser.close();await new Promise(done=>server?.close(done));});

async function open(browser,width,mode="rental",state="powered"){
 const page=await browser.newPage({viewport:{width,height:850},reducedMotion:"reduce"});
 const quotes=[],submits=[];
 await page.route("**/api/**",async route=>{
  const request=route.request(),url=request.url();
  let result={};
  if(url.includes("/setup-service/quote"))result={eligible:true,feeCents:2500};
  else if(url.includes("/setup-service"))result={enabled:true,name:"Setup and teardown",description:null,minimumChargeCents:0,allowPackageSetup:true,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
  else if(url.includes("/customer-addons")){
   result={addons:state==="powered"?[generator,accessory]:[accessory],themedBanners:[],generatorAvailability:state==="powered"?"available":"not_checked",
    electrical:{state,items:[{id:rentalId,name:"Table",quantity:1,state,devices:[],customerInstructions:null}],deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:state==="unknown"}};
  }else if(url.includes("/mixed-cart")){
   const body=request.postDataJSON(),lines=(body.selections??[]).map(line=>({...line,name:line.kind==="package"?"Package":"Table",unitPriceCents:line.kind==="addon"?(line.id===generator.id?generator.unitPriceCents:accessory.unitPriceCents):line.kind==="package"?10000:1000,subtotalCents:10000*line.quantity}));
   const rentalSubtotalCents=lines.filter(l=>l.kind!=="addon").reduce((s,l)=>s+l.unitPriceCents*l.quantity,0);
   const addonSubtotalCents=lines.filter(l=>l.kind==="addon").reduce((s,l)=>s+l.unitPriceCents*l.quantity,0);
   result={lines,rentalSubtotalCents,addonSubtotalCents,discountCents:0,totalCents:rentalSubtotalCents+addonSubtotalCents,available:true,issues:[],eligibleAddons:[generator,accessory],equipment:[{inventoryItemId:rentalId,quantity:1}]};
  }else if(url.includes("/rental-prices"))result={prices:[{rentalItemId:rentalId,baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000}]};
  else if(url.includes("/rental-availability"))result={availability:{[rentalId]:50},bufferMinutes:0};
  else if(url.includes("smart-upsells"))result={categories:[],available:[]};
  else if(url.includes("/api/checkout/promo"))result={code:"SAVE",name:"Save",discountCents:100,totalCents:900};
  else if(url.includes("/api/checkout")){
   const body=request.postDataJSON();
   if(body.action==="quote"){
    quotes.push(body);
    const addons=(body.customerCatalogAddons??[]).reduce((sum,a)=>sum+(a.catalogId===generator.id?generator.unitPriceCents:accessory.unitPriceCents)*a.quantity,0);
    const subtotalCents=(mode==="rental"?1000:mode==="mixed"?11000:10000)+addons+(body.setupSelected?2500:0);
    const taxCents=Math.round(subtotalCents*.08),totalCents=subtotalCents+taxCents,depositCents=Math.round(totalCents*.25);
    result={quoteToken:"test-token",consentTermsKey:JSON.stringify([subtotalCents,taxCents,depositCents,body.promoCode]),expiresAt:Date.now()+60000,
     subtotalCents,discountCents:0,deliveryFeeCents:0,taxCents,totalCents,depositCents,remainingBalanceCents:totalCents-depositCents,displayMode:"exclusive"};
   }else{
    submits.push(body);result={url:origin+"/stripe?amount="+body.acceptedDepositCents,totalCents:body.acceptedTotalCents};
   }
  }
  await route.fulfill({json:result});
 });
 await page.goto(origin+"/?mode="+mode);
 await page.getByRole("button",{name:mode==="rental"?"Continue to checkout":"Continue with package booking",exact:true}).first().click({timeout:15000});
 return {page,quotes,submits};
}
async function fillContact(page){
 for(const [name,value] of Object.entries({firstName:"Alex",lastName:"Smith",email:"alex@example.com",phone:"4805550123",address:"123 Main Street",city:"Mesa",zipCode:"85201"}))
  await page.locator('input[name="'+name+'"]').fill(value);
}
async function waitQuote(page){
 try{await page.waitForFunction(()=>Boolean(document.querySelector('input[name="agreementAccepted"]:not(:disabled)')),{}, {timeout:15000});}
 catch(error){throw Error(error.message+"\n"+(await page.locator("body").innerText()).slice(-3500)+"\n"+JSON.stringify(await page.locator("input").evaluateAll(inputs=>inputs.filter(i=>i.required).map(i=>[i.name,i.value]))));}
}

async function waitForQuote(quotes,predicate){
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  if(quotes.length&&predicate(quotes.at(-1)))return;
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 assert.fail("Expected quote was not received: "+JSON.stringify(quotes.at(-1)?.customerCatalogAddons));
}

test("power cards, single questions, pricing and payment across layouts and flows",async()=>{
 for(const [name,browser] of browsers)for(const width of [375,390,430,1280])for(const mode of ["rental","inflatable","mixed","christmas"]){
  let fixture;
  try{
   fixture=await open(browser,width,mode);
   const {page,quotes,submits}=fixture;
   const group=page.getByRole("group",{name:"Will you have electricity at your event?"});
   await group.waitFor();
   assert.equal(await group.count(),1);
   assert.equal(await page.locator(".promo-code-box").count(),1);
   assert.equal(await group.getByRole("radio",{name:/I need a generator/}).count(),1);
   assert.equal(await page.getByRole("button",{name:/^Add Generator$/}).count(),0); // generator is offered in the power cards only
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"horizontal overflow");
   const yes=group.getByRole("radio",{name:/Yes, I have power/});
   const gen=group.getByRole("radio",{name:/I need a generator/});
   await group.locator("label").filter({hasText:"Yes, I have power"}).click();
   assert.equal(await yes.isChecked(),true,"power selected");
   await group.locator("label").filter({hasText:"I need a generator"}).click();
   await page.waitForFunction(()=>document.querySelector('input[name="power-need"][value^="generator:"]')?.checked);
   assert.equal(await gen.isChecked(),true,"generator selected");
   assert.match(await group.innerText(),/\$123\.45/);
   await group.getByRole("status").filter({hasText:/confirm generator capacity/}).waitFor();
   await fillContact(page);await waitQuote(page);
   assert.equal(quotes.at(-1).customerCatalogAddons[0].catalogId,generator.id);
   await group.locator("label").filter({hasText:"I’m not sure"}).click();
   await waitForQuote(quotes,q=>q.customerCatalogAddons.length===0);await waitQuote(page);
   assert.equal((quotes.at(-1).customerCatalogAddons??[]).length,0);
   assert.equal(await group.getByRole("radio",{name:/I’m not sure/}).isChecked(),true);
   await group.getByRole("radio",{name:/Yes, I have power/}).focus();
   await page.keyboard.press("ArrowDown");
   await page.waitForFunction(()=>document.querySelector('input[name="power-need"][value^="generator:"]')?.checked);
   assert.equal(await gen.isChecked(),true,"generator selected");
   await waitQuote(page);
   const total=quotes.findLast(q=>q.customerCatalogAddons.some(a=>a.catalogId===generator.id));
   assert.equal(total.customerCatalogAddons[0].catalogId,generator.id);
   await page.getByRole("button",{name:"← Back to rentals"}).click();
   await page.getByRole("button",{name:mode==="rental"?"Continue to checkout":"Continue with package booking",exact:true}).first().click();
   assert.equal(await page.getByRole("radio",{name:/I need a generator/}).isChecked(),true,"generator retained");
   await fillContact(page);await waitQuote(page);
   await page.locator('input[name="agreementAccepted"]').check();
   const notesSummary=page.locator(".rental-event-notes summary");
   await notesSummary.evaluate(element=>element.scrollIntoView({block:"center",behavior:"instant"}));
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await notesSummary.click();
   await page.locator(".rental-event-notes[open]").waitFor();
   await page.locator('textarea[name="notes"]').fill("Gate code available on arrival");
   assert.equal(await page.locator('input[name="agreementAccepted"]').isChecked(),true,"consent persists after notes");
   await page.getByRole("button",{name:/Reserve Now/}).click();
   await page.waitForURL("**/stripe?amount=**");
   assert.equal(submits.length,1);
   assert.equal(new URL(page.url()).searchParams.get("amount"),String(submits[0].acceptedDepositCents));
   const subtotal=(mode==="rental"?1000:mode==="mixed"?11000:10000)+12345;
   assert.equal(submits[0].acceptedTotalCents,subtotal+Math.round(subtotal*.08));
  }catch(error){throw Error(`${name} ${width} ${mode}: ${error.stack}`);}
  finally{await fixture?.page.close();}
 }
});

test("nonpowered equipment omits power questions and setup and accessories remain editable",async()=>{
 for(const [,browser] of browsers)for(const width of [390,1280])for(const mode of ["rental","furniture"]){
  const {page,quotes}=await open(browser,width,mode,"nonpowered");
  try{
   assert.equal(await page.getByRole("group",{name:/electricity at your event/}).count(),0);
   const setup=page.getByRole("checkbox",{name:/Setup and teardown/});
   assert.equal(await setup.count(),1);
   await setup.check();
   await page.getByRole("button",{name:"Add Table covers",exact:true}).click();
   await fillContact(page);await waitQuote(page);
   assert.equal(quotes.at(-1).setupSelected,true);
   assert.equal(quotes.at(-1).customerCatalogAddons[0].catalogId,accessory.id);
   await setup.uncheck();await waitForQuote(quotes,q=>q.setupSelected!==true);await waitQuote(page);
   assert.equal(quotes.at(-1).setupSelected,false);
  }finally{await page.close();}
 }
});

test("generator quantity and removal update the automatic quote",async()=>{
 for(const [,browser] of browsers){
  const {page,quotes}=await open(browser,390,"rental");
  try{
   await page.getByRole("radio",{name:/I need a generator/}).click();
   await fillContact(page);await waitQuote(page);
   await page.getByRole("button",{name:"Add one generator"}).click();
   await waitForQuote(quotes,q=>q.customerCatalogAddons.some(a=>a.catalogId===generator.id&&a.quantity===2));
   await waitQuote(page);
   assert.equal(await page.getByRole("button",{name:"Add one generator"}).isDisabled(),true);
   await page.getByRole("button",{name:"Remove one generator"}).click();
   await page.getByRole("button",{name:"Remove one generator"}).click();
   await waitForQuote(quotes,q=>q.customerCatalogAddons.length===0);
   await waitQuote(page);
   assert.equal(await page.getByRole("radio",{name:/I need a generator/}).isChecked(),false);
  }finally{await page.close();}
 }
});

test("standalone package promotion remains applied to automatic pricing",async()=>{
 for(const [,browser] of browsers){
  const {page,quotes}=await open(browser,390,"inflatable");
  try{
   await page.getByRole("textbox",{name:"Promo code"}).fill("SAVE");
   await page.getByRole("button",{name:"Apply",exact:true}).click();
   await fillContact(page);
   await waitForQuote(quotes,q=>q.promoCode==="SAVE");
   await waitQuote(page);
   assert.equal(await page.locator(".promo-code-box").count(),1);
   await page.getByRole("button",{name:"Remove",exact:true}).click();
   await waitForQuote(quotes,q=>!q.promoCode);
  }finally{await page.close();}
 }
});

test("capture power section screenshots",async()=>{
 if(!process.env.CHECKOUT_SCREENSHOT_DIR)return;
 await mkdir(process.env.CHECKOUT_SCREENSHOT_DIR,{recursive:true});
 for(const width of [390,1280]){
  const {page}=await open(browsers[0][1],width);
  try{
   const group=page.getByRole("group",{name:/electricity at your event|suitable electrical power/});
   await group.waitFor();
   await group.getByRole("radio").first().check();
   await group.screenshot({path:`${process.env.CHECKOUT_SCREENSHOT_DIR}/power-${width}.png`});
  }finally{await page.close();}
 }
});
