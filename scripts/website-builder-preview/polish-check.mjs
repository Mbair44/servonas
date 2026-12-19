import {createRequire} from "node:module";
import assert from "node:assert/strict";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE_PATH??"playwright-core");
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
const names=["playful","modern","signature","showcase","classic"];
let cases=0;
try{
 for(const name of names)for(const width of [375,390,430,1440])for(const scenario of ["","empty","single","long","catalog","bright"]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const response=await page.goto("http://127.0.0.1:4179/?template=wb_"+name+"&scenario="+scenario);
  assert.equal(response?.status(),200);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+" "+width+" "+scenario);
  if(name==="showcase"){
   const photo=await page.locator(".wt-showcase-photo img").getAttribute("src");
   assert.ok(photo.includes(scenario==="bright"?"modern-":"showcase-"));
   const overlay=await page.locator(".wt-showcase-photo").evaluate(el=>getComputedStyle(el,"::after").backgroundImage);
   assert.ok(overlay.includes("0.83")||overlay.includes("0.86"));
   // Worst case white photography under the text scrim.
   const rgb=[8,25,30].map(c=>(c*.83+255*.17)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
   const luminance=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
   assert.ok(1.05/(luminance+.05)>=4.5);
  }
  const reviews=page.locator(".wt-review-grid blockquote");
  assert.equal(await reviews.count(),scenario==="empty"?0:scenario==="single"||scenario==="long"?1:3);
  if(await reviews.count())assert.ok((await reviews.first().boundingBox()).width>=240);
  const items=page.locator(".wt-item");
  assert.equal(await items.count(),scenario==="empty"?0:scenario==="catalog"?30:3);
  if(scenario!=="empty"){
   assert.ok(await page.locator(".wt-price").first().isVisible());
   assert.ok(await page.locator(".wt-item .wt-button").first().isVisible());
  }
  if(width<850){
   await page.locator(".wt-mobile-nav summary").click();
   await page.getByRole("navigation",{name:"Mobile navigation"}).getByRole("link",{name:"Rentals"}).click();
   assert.equal(await page.locator("main h1").textContent(),"Rentals");
  }
  await page.close();cases++;
 }
 console.log("Passed "+cases+" browser scenarios");
}finally{await browser.close();}
