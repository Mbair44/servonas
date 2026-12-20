const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH||"playwright-core");
const assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 let cases=0;
 try{
  for(const template of ["wb_playful","wb_modern","wb_signature","wb_showcase","wb_classic"])
   for(const scenario of ["empty","single","long","catalog","bright","foreign"])
    for(const width of [375,390,430,1440]){
     const page=await browser.newPage({viewport:{width,height:900}});
     await page.goto("http://127.0.0.1:4182/?plan=growth&template="+template+"&scenario="+scenario);
     await page.locator(".wt-site").waitFor();
     assert.equal(await page.locator(".wt-review-grid blockquote").count(),["empty","foreign"].includes(scenario)?0:["single","long"].includes(scenario)?1:3);
     if(scenario==="foreign")assert.equal(await page.getByText("Private review").count(),0);
     assert.equal(await page.locator(".wt-item").count(),["empty","foreign"].includes(scenario)?0:scenario==="catalog"?30:3);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,template+" "+scenario+" "+width);
     await page.close();cases++;
    }
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto("http://127.0.0.1:4182/?conflict=1");
  await page.getByRole("button",{name:"02 Featured rentals"}).click();
  await page.getByRole("checkbox",{name:"Visible on page"}).uncheck();
  assert.equal(await page.locator(".wt-inventory").count(),0);
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  assert.equal(await page.locator(".wt-inventory").count(),1);
  await page.getByRole("button",{name:"Duplicate section"}).click();
  await page.getByRole("button",{name:"Move up"}).click();
  await page.getByRole("button",{name:"Remove section"}).click();
  await page.getByRole("button",{name:"02 Featured rentals"}).click();
  await page.getByLabel("Heading",{exact:true}).fill("Featured collection");
  await page.getByRole("button",{name:"Save draft"}).click();
  await page.getByRole("button",{name:"Reload saved draft"}).waitFor();
  await page.getByRole("button",{name:"Add page",exact:false}).click();
  await page.getByLabel("URL slug").fill("booking");
  assert.equal(await page.getByRole("button",{name:"Save draft"}).isDisabled(),true);
  await page.getByLabel("URL slug").fill("party-services");
  await page.getByRole("button",{name:"Branding",exact:true}).click();
  await page.locator(".we-color input").nth(1).fill("#ffffff");
  assert.equal(await page.getByRole("button",{name:"Save draft"}).isDisabled(),true);
  await page.close();
  console.log("Passed "+cases+" template scenarios and editor conflict, page, section and contrast interactions.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
