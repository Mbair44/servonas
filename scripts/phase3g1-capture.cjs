// Capture the fixture-only preview started by phase3g1-preview.tsx.
const {chromium}=require("playwright-core");
const fs=require("node:fs");
const path=require("node:path");
(async()=>{
 const out=path.join(process.cwd(),"docs/phase3g1/screenshots");
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 try{
  for(const [size,viewport] of [["desktop",{width:1440,height:900}],["mobile",{width:390,height:844}]]){
   for(const view of ["signup","setup"]){
    const page=await browser.newPage({viewport});
    const response=await page.goto("http://127.0.0.1:4193/"+view,{waitUntil:"networkidle"});
    if(!response?.ok())throw Error("Preview failed "+view);
    await page.getByRole("heading",{name:view==="signup"?"Create your account":"Create your workspace"}).waitFor();
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
    if(overflow)throw Error("Horizontal overflow "+size+" "+view);
    await page.screenshot({path:path.join(out,view+"-"+size+".png"),fullPage:true});
    await page.close();
   }
  }
 }finally{await browser.close();}
 console.log("Captured four fixture previews without horizontal overflow.");
})().catch(e=>{console.error(e);process.exitCode=1});
