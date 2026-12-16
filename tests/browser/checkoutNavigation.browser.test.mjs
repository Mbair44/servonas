import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {build} from "esbuild";
import {chromium,webkit} from "playwright-core";

let server,origin,browsers=[];
before(async()=>{
 const result=await build({entryPoints:["tests/browser/checkoutNavigationHarness.tsx"],bundle:true,platform:"browser",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"test"',"process.env":"{}"},outfile:"/tmp/checkout-bundle.js",write:false});
 const css=await readFile("app/globals.css");
 server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(result.outputFiles.find(file=>file.path.endsWith(".js")).contents);}
  else if(req.url==="/globals.css"){res.setHeader("content-type","text/css");res.end(css);}
  else if(req.url.startsWith("/host?")){
   const params=new URL(req.url,"http://localhost").searchParams;
   const mode=params.get("mode");
   res.setHeader("content-type","text/html");
   res.end(`<!doctype html><html><body><iframe title="Booking" ${params.has("blocked")?'sandbox="allow-scripts allow-same-origin"':''} src="/?mode=${encodeURIComponent(mode??"rental")}&amp;handoff=1" style="width:100%;height:900px"></iframe></body></html>`);
  }
  else if(req.url.startsWith("/checkout-target")){res.setHeader("content-type","text/html");res.end("<!doctype html><h1>Checkout destination</h1>");}
  else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');}
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));
 origin=`http://127.0.0.1:${server.address().port}`;
 for(const [name,engine,options] of [["Chromium",chromium,{channel:"chrome"}],["WebKit",webkit,{}]]){
  try{browsers.push([name,await engine.launch({headless:true,...options})]);}
  catch(error){if(process.env.CHECKOUT_REQUIRE_BROWSERS==="1")throw error;console.warn(`${name} unavailable: ${error.message.split("\n")[0]}`);}
 }
 assert.ok(browsers.length,"At least one browser is required");
});

test("embedded Review booking and package checkout navigate without a host message listener",async()=>{
 for(const [name,browser] of browsers)for(const width of [390,1280])for(const mode of ["rental","furniture","mixed","christmas"]){
  const page=await openPage(browser,width,mode);
  try{
   await page.goto(`${origin}/host?mode=${mode}`);
   const frame=page.frameLocator('iframe[title="Booking"]');
   const next=mode==="rental"?frame.locator(".selection-bar").getByRole("button",{name:"Review booking"}):frame.getByRole("button",{name:"Continue with package booking"});
   await next.click({timeout:15000});
   await page.waitForURL("**/checkout-target?**",{timeout:15000});
   const url=new URL(page.url());
   const draft=JSON.parse(url.searchParams.get("bookingDraftHandoff")).draft;
   assert.equal(Object.values(draft.packages).some(q=>q>0),mode!=="rental");
   assert.equal(Object.values(draft.rentals).some(q=>q>0),mode==="rental"||mode==="mixed");
   if(mode==="christmas")assert.equal(url.searchParams.get("offer"),"christmas");
  }catch(error){throw Error(`${name} ${width} ${mode}: ${error.message}`);}
  finally{await page.close();}
 }
});

test("embedded checkout remains usable when the host blocks top navigation",async()=>{
 const page=await openPage(browsers[0][1],390,"rental");
 try{
  await page.goto(`${origin}/host?mode=rental&blocked=1`);
  const frame=page.frameLocator('iframe[title="Booking"]');
  await frame.locator(".selection-bar").getByRole("button",{name:"Review booking"}).click();
  await frame.getByRole("heading",{name:"Complete your reservation",level:1}).waitFor();
  assert.equal(await frame.locator('input[name="firstName"]').count(),1);
 }finally{await page.close();}
});

test("each individual rental review button opens and positions checkout",async()=>{
 for(const [name,browser] of browsers)for(const width of [390,1280])for(const selector of [".catalog-inline-cart-button",".selection-bar button",".rental-party-actions button:last-child"]){
  const page=await openPage(browser,width,"rental");
  try{
   const next=selector.includes("rental-party-actions")?page.getByRole("button",{name:"Continue to checkout",exact:true}):page.locator(selector);
   await next.click();
   await assertPosition(page,page.getByRole("heading",{name:"Complete your reservation",level:1}));
  }catch(error){throw Error(`${name} ${width} ${selector}: ${error.message}`);}
  finally{await page.close();}
 }
});

test("a stranded handoff from an earlier embedded visit does not lock the saved cart",async()=>{
 const page=await openPage(browsers[0][1],390,"rental");
 try{
  await page.locator(".selection-bar button").waitFor();
  await page.evaluate(()=>{
   const key="servonas.booking-draft.v1.test.standard";
   localStorage.setItem(key+".handoff",JSON.parse(localStorage.getItem(key)).revision);
  });
  await page.reload();
  await page.locator(".selection-bar button").click();
  await assertPosition(page,page.getByRole("heading",{name:"Complete your reservation",level:1}));
  assert.equal(await page.evaluate(()=>localStorage.getItem("servonas.booking-draft.v1.test.standard.handoff")),null);
 }finally{await page.close();}
});
after(async()=>{for(const [,browser] of browsers)await browser.close();await new Promise(done=>server?.close(done));});

async function openPage(browser,width,mode,slow=false){
 const page=await browser.newPage({viewport:{width,height:850},reducedMotion:"reduce"});
 page.setDefaultTimeout(15000);
 page.on("pageerror",error=>console.error("Page error:",error.message));
 await page.route("**/api/**",async route=>{
  const request=route.request(),url=request.url();
  let payload={};
  if(url.includes("/setup-service"))payload={enabled:false,standalonePackageCheckoutEnabled:true,mixedCheckoutEnabled:true};
  else if(url.includes("/mixed-cart")){
   if(slow)await new Promise(done=>setTimeout(done,250));
   const body=request.postDataJSON(),lines=(body.selections??[]).map(line=>({...line,name:line.kind==="package"?"Package":"Table",unitPriceCents:10000,subtotalCents:10000*line.quantity}));
   payload={lines,rentalSubtotalCents:10000,addonSubtotalCents:0,discountCents:0,totalCents:10000,available:true,issues:[],eligibleAddons:[],equipment:[{inventoryItemId:"20000000-0000-4000-8000-000000000001",quantity:1}]};
  }else if(url.includes("/customer-addons"))payload={addons:[],themedBanners:[],generatorAvailability:"not_configured",electrical:{items:[],state:"nonpowered",deviceCount:0,assessment:"unknown",generatorSelected:false,customerAnswer:null,officeReview:false}};
  else if(url.includes("/rental-availability"))payload={availability:{"20000000-0000-4000-8000-000000000001":50},bufferMinutes:0};
  else if(url.includes("/rental-prices"))payload={prices:[{rentalItemId:"20000000-0000-4000-8000-000000000001",baseUnitPriceCents:1000,additionalDayUnitPriceCents:1000,rentalDays:1,totalUnitPriceCents:1000}]};
  else if(url.includes("smart-upsells"))payload={categories:[],available:[]};
  await route.fulfill({json:payload});
 });
 if(mode==="multiple")await page.addInitScript(()=>localStorage.setItem("servonas.rental-booking-packages.test",JSON.stringify({"10000000-0000-4000-8000-000000000002":1})));
 await page.goto(`${origin}/?mode=${mode}`);
 return page;
}
async function assertPosition(page,heading){
 await heading.waitFor();
 await page.waitForFunction(el=>{const r=el.getBoundingClientRect(),h=document.querySelector(".sv-header").getBoundingClientRect();return document.activeElement===el&&r.top>=h.bottom-1&&r.top<=h.bottom+40;},await heading.elementHandle());
 const geometry=await heading.evaluate(el=>({top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,viewport:innerHeight,header:document.querySelector(".sv-header").getBoundingClientRect().bottom,focused:document.activeElement===el}));
 assert.ok(geometry.top>=geometry.header-1&&geometry.top<=geometry.header+40,heading.toString()+" "+JSON.stringify(geometry));
 assert.ok(geometry.bottom<geometry.viewport&&geometry.focused,JSON.stringify(geometry));
}

test("checkout positioning across sizes, flows and browser engines",async()=>{
 for(const [name,browser] of browsers)for(const width of [375,390,430,768,1280,1440])for(const mode of ["furniture","inflatable","rental","multiple","mixed","christmas"]){
  const page=await openPage(browser,width,mode,mode==="christmas");
  try{
   const next=page.getByRole("button",{name:mode==="rental"?"Continue to checkout":"Continue with package booking",exact:true}).first();
   await next.waitFor({state:"visible"});
   await page.waitForFunction(el=>!el.disabled,await next.elementHandle());
   await next.evaluate(el=>el.scrollIntoView({block:"end",behavior:"instant"}));
   if(mode==="furniture"&&width===390&&process.env.CHECKOUT_SCREENSHOT_DIR)await page.screenshot({path:process.env.CHECKOUT_SCREENSHOT_DIR+"/checkout-before.png"});
   await next.evaluate(el=>{el.click();el.click();});
   await assertPosition(page,page.getByRole("heading",{name:"Complete your reservation",level:1}));
   if(mode==="furniture"&&width===390&&process.env.CHECKOUT_SCREENSHOT_DIR){await page.screenshot({path:process.env.CHECKOUT_SCREENSHOT_DIR+"/checkout-after.png"}); }
   await page.getByRole("button",{name:"Back to rentals"}).evaluate(el=>{el.scrollIntoView({block:"center",behavior:"instant"});el.click();});
   await assertPosition(page,page.getByRole("heading",{name:/Available rentals for|Choose your rentals/}));
  }catch(error){throw Error(`${name} ${width} ${mode}: ${error.message}`);}
  finally{await page.close();}
 }
});

test("editing fields keeps position and native validation reveals the first invalid field",async()=>{
 const page=await openPage(browsers[0][1],390,"furniture");
 try{
  await page.getByRole("button",{name:"Continue with package booking"}).click();
  const field=page.locator('input[name="firstName"]');
  await field.evaluate(el=>{el.focus({preventScroll:true});el.scrollIntoView({block:"center",behavior:"instant"});});
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const before=await page.evaluate(()=>scrollY);
  await page.keyboard.insertText("Alexandra");
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await page.evaluate(()=>scrollY),before);
  await page.locator(".rental-checkout").evaluate(form=>form.requestSubmit());
  const invalid=page.locator(".rental-checkout input:invalid").first();
  await invalid.waitFor();
  const box=await invalid.boundingBox();
  assert.ok(box&&box.y>=70&&box.y<850,JSON.stringify(box));
 }finally{await page.close();}
});
