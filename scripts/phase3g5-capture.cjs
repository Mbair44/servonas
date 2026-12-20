const {chromium}=require("playwright-core");
const fs=require("node:fs");
(async()=>{
 const dir="docs/phase3g5/screenshots";fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 try{
  for(const [size,viewport] of [["desktop",{width:1440,height:900}],["mobile",{width:390,height:844}]]){
   for(const state of ["zero","eight","nine","ten","plans","checkout","upgraded"]){
    const page=await browser.newPage({viewport});
    const response=await page.goto("http://127.0.0.1:4198/"+state,{waitUntil:"networkidle"});
    if(!response?.ok())throw Error("Preview failed "+state);
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("Horizontal overflow "+state);
    await page.screenshot({path:`${dir}/${state}-${size}.png`,fullPage:true});await page.close();
   }
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
