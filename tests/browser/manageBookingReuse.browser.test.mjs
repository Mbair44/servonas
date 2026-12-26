import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {build} from "esbuild";
import {chromium} from "playwright-core";

test("existing checkout button handles desktop and mobile success and expiry",async()=>{
 const bundle=await build({stdin:{contents:`
  import React from "react";
  import {createRoot} from "react-dom/client";
  import {ManageBookingReuseCheckout} from "./components/ManageBookingReuseCheckout";
  createRoot(document.getElementById("root")).render(<ManageBookingReuseCheckout token="test-token" amount={7933}/>);
 `,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,platform:"browser",jsx:"automatic"});
 const server=createServer((req,res)=>{
  if(req.url==="/bundle.js"){res.setHeader("content-type","text/javascript");res.end(bundle.outputFiles[0].contents);}
  else {res.setHeader("content-type","text/html");res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/bundle.js"></script>');}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 let browser;
 try{
  browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
  for(const width of [375,1280]){
   const page=await browser.newPage({viewport:{width,height:800}});
   let requests=0;
   await page.route("**/api/manage-booking/test-token/reuse-checkout",async route=>{
    requests++;
    await route.fulfill({status:requests===1?409:200,json:requests===1?
     {error:"This checkout has expired. Please contact the rental business."}:
     {checkoutUrl:"https://checkout.stripe.com/test-existing"}});
   });
   await page.route("https://checkout.stripe.com/test-existing",route=>route.fulfill({body:"Existing checkout"}));
   await page.goto("http://127.0.0.1:"+server.address().port);
   const button=page.getByRole("button",{name:"Pay $79.33 now"});
   await button.click();
   await page.getByRole("alert").getByText(/expired/).waitFor();
   await button.click();
   await page.waitForURL("https://checkout.stripe.com/test-existing");
   assert.equal(requests,2);
   await page.close();
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
