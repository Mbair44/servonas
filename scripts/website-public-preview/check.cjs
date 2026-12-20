const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH||"playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const out=process.env.WEBSITE_SCREENSHOT_DIR||path.resolve("docs/phase3e/screenshots");
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 let cases=0;
 try{
  for(const template of ["wb_playful","wb_modern","wb_signature","wb_showcase","wb_classic"])
   for(const width of [375,768,1440]){
    const page=await browser.newPage({viewport:{width,height:width===375?812:900}});
    const base="http://127.0.0.1:4191/sites/"+template;
    assert.equal((await page.goto(base,{waitUntil:"networkidle"})).status(),200);
    assert.equal(await page.locator("main h1").count(),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.locator("img:not([alt])").count(),0);
    const hero=page.locator(".wt-hero img").first();
    if(await hero.count()){
     await hero.evaluate(img=>img.decode());
     assert.ok(await hero.evaluate(img=>img.naturalWidth>0));
    }
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),"Skip to content");
    await page.evaluate(()=>document.activeElement?.blur());
    const timing=await page.evaluate(()=>performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd);
    console.log(template,width,"DOM ready ms",Math.round(timing||0));
    await page.screenshot({path:path.join(out,template+"-"+width+".jpg"),type:"jpeg",quality:78});
    const mobile=await page.locator(".wt-mobile-nav summary").isVisible();
    if(mobile)await page.locator(".wt-mobile-nav summary").click();
    await page.getByRole("navigation",{name:mobile?"Mobile navigation":"Main navigation"}).getByRole("link",{name:"Rentals"}).click();
    assert.equal(await page.locator("main h1").textContent(),"Rentals");
    assert.equal((await page.request.get(base+"/missing-page")).status(),404);
    await page.goto(base+"?noBooking=1");
    assert.equal(await page.getByText("Book a rental",{exact:false}).count(),0);
    await page.close();cases++;
   }
  console.log("Passed "+cases+" local public-renderer viewport cases.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
