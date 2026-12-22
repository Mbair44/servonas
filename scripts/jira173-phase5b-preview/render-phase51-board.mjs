import {chromium} from "playwright-core";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const dir=path.join(root,"docs/jira-173-phase51a-review");
const samples=[
 ["pickup-light","01 · Pickup / light"],["pickup-dark","02 · Pickup / dark"],["employee-search","03 · Employee search"],
 ["both-review","04 · Both operations / confirm"],["reassign","05 · Reassign delivery"],["unassign","06 · Unassign primary"],
 ["conflict-dark","07 · Scheduling conflict"],["error-retry","08 · Error and retry"],["small-enlarged","09 · Small screen / enlarged text"]
];
const cards=await Promise.all(samples.map(async ([file,label])=>{
 const data=(await fs.readFile(path.join(dir,"screens",file+".png"))).toString("base64");
 return `<article><h2>${label}</h2><img src="data:image/png;base64,${data}"></article>`;
}));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:2});
 await page.setContent(`<!doctype html><meta charset="utf-8"><style>
 *{box-sizing:border-box}body{margin:0;background:#e8edf4;color:#19283c;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;padding:36px}
 h1{font-size:40px;margin:0 0 5px}p{font-size:19px;color:#526579;margin:0 0 28px}
 main{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}article{background:white;border:1px solid #ccd6e3;border-radius:18px;padding:16px;overflow:hidden}
 h2{font-size:21px;margin:0 0 14px}img{display:block;width:100%;height:auto;border-radius:10px}
 </style><h1>Servonas · Technician assignment</h1><p>Phase 5.1A · Browser-rendered review · Illustrative data</p><main>${cards.join("")}</main>`);
 await page.screenshot({path:path.join(dir,"assignment-review-board.png"),fullPage:true});
}finally{await browser.close();}
