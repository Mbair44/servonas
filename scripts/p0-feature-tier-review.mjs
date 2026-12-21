import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {chromium} from "playwright-core";
import {mkdir} from "node:fs/promises";
import noticeModule from "../components/CapabilityUpgradeNotice.tsx";
const {CapabilityUpgradeNotice}=noticeModule;

const out=new URL("../docs/security/p0-feature-tier-review/",import.meta.url);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
try{
 for(const capability of ["smart_upsells","sms_messaging","advanced_reporting"]){
  for(const [size,width,height] of [["desktop",1280,800],["mobile",390,844]]){
   const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
   const card=renderToStaticMarkup(React.createElement(CapabilityUpgradeNotice,{capability,slug:"review-workspace"}));
   await page.setContent(`<!doctype html><html><head><style>body{margin:0;background:#eef3f9;font-family:system-ui,sans-serif;color:#142641}main{max-width:1000px;margin:40px auto;padding:16px}header{margin-bottom:24px;font-size:18px;font-weight:700}section{box-sizing:border-box}a{display:inline-block}</style></head><body><main><header>Servonas · Plan access review</header>${card}</main></body></html>`);
   await page.screenshot({path:new URL(`${capability}-${size}.png`,out).pathname});
   await page.close();
  }
 }
}finally{await browser.close();}
