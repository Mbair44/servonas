import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE_PATH??"playwright-core");
import {mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser=await chromium.launch({headless:true,...(executablePath&&existsSync(executablePath)?{executablePath}:{})});
const output=path.resolve(process.env.WEBSITE_SCREENSHOT_DIR??"docs/phase3b-polish/screenshots");
await mkdir(output,{recursive:true});
try{
 for(const name of ["playful","modern","signature","showcase","classic"]){
  for(const width of [375,768,1440]){
   const page=await browser.newPage({viewport:{width,height:width===375?812:width===768?1024:900},deviceScaleFactor:1});
   const response=await page.goto(`http://127.0.0.1:4179/?template=wb_${name}`,{waitUntil:"networkidle"});
   assert.equal(response?.status(),200);
   await page.locator("img").evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading="eager";return img.decode();})));
   assert.equal(await page.locator("main h1").count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`${name} overflow at ${width}`);
   await page.screenshot({path:path.join(output,`${name}-${width}.jpg`),type:"jpeg",quality:86,fullPage:true});
   if(width<=850){
    await page.locator(".wt-mobile-nav summary").click();
    await page.getByRole("navigation",{name:"Mobile navigation"}).getByRole("link",{name:"Rentals"}).click();
   }else await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Rentals"}).click();
   await page.waitForURL("**/*page=collection");
   assert.equal(await page.locator("main h1").textContent(),"Rentals");
   assert.equal(await page.locator(".wt-item").count(),3);
   await page.close();
   console.log(`Captured ${name} at ${width}px`);
  }
 }
}finally{await browser.close();}
