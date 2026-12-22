import {chromium} from "playwright-core";
import fs from "node:fs/promises";
import path from "node:path";
const folder="docs/jira-173-phase6b-review";
const groups=[
 ["Inbox","inbox","unread"],["Conversation","detail","failed"],
 ["Attachments and recipients","attachment","new-search"],["Access and composition","restricted","new"],["Assigned job","job"]
];
let html='<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;background:#e8edf4;color:#17263b;font-family:Arial,sans-serif;padding:28px}h1{font-size:38px;margin:0 0 6px}p{font-size:18px;margin:0 0 24px}h2{font-size:25px;margin:26px 0 10px}.grid{display:grid;grid-template-columns:repeat(4,390px);gap:16px}.tile{background:white;border-radius:12px;padding:8px;box-shadow:0 1px 5px #9aa8ba}b{display:block;font-size:17px;padding:5px 4px 10px}img{display:block;width:374px;height:810px;border-radius:8px}</style></head><body><h1>Jira #173 · Phase 6B</h1><p>Local component renders · Synthetic data · Light and dark</p>';
for(const [label,...states] of groups){
 html+='<h2>'+label+'</h2><div class="grid">';
 for(const state of states)for(const mode of ["light","dark"]){
  const bytes=await fs.readFile(path.join(folder,"screens",state+"-"+mode+".png"));
  html+='<div class="tile"><b>'+state.replace("-"," ")+" · "+mode+'</b><img src="data:image/png;base64,'+bytes.toString("base64")+'"></div>';
 }
 html+='</div>';
}
html+='</body></html>';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1640,height:1000},deviceScaleFactor:2});
 await page.setContent(html);await page.locator("img").last().evaluate(img=>img.decode());
 await page.screenshot({path:path.join(folder,"review-board.png"),fullPage:true});
}finally{await browser.close();}
