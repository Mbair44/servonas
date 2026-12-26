import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {build} from "esbuild";
import {chromium} from "playwright-core";

const root=process.cwd();
let browser,server,origin,temporary;

before(async()=>{
 temporary=await mkdtemp(join(tmpdir(),"employee-dialog-browser-"));
 await build({entryPoints:[resolve(root,"tests/browser/employeeDialogHarness.tsx")],outfile:join(temporary,"bundle.js"),bundle:true,platform:"browser",format:"iife",jsx:"automatic",plugins:[{
  name:"next-browser-fixture",setup(build){
   build.onResolve({filter:/^next\/link$/},()=>({path:resolve(root,"tests/browser/nextLink.tsx")}));
   build.onResolve({filter:/^next\/navigation$/},()=>({path:resolve(root,"tests/browser/nextNavigation.ts")}));
  },
 }]});
 server=createServer(async(request,response)=>{
  const path=request.url??"/";
  if(path==="/"){response.setHeader("content-type","text/html");response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');return;}
  const file=path==="/bundle.js"?join(temporary,"bundle.js"):resolve(root,"app",path.slice(1));
  try{const bytes=await readFile(file);response.setHeader("content-type",path.endsWith(".css")?"text/css":"application/javascript");response.end(bytes);}catch{response.statusCode=404;response.end();}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
});

after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));if(temporary)await rm(temporary,{recursive:true,force:true});});

async function pageAt(width=1100){const page=await browser.newPage({viewport:{width,height:850}});await page.goto(origin);return page;}
async function add(page){await page.getByRole("button",{name:"Add employee",exact:true}).first().click();return page.getByRole("dialog",{name:"Add employee"});}

test("clean Close, Cancel, and Escape dismiss the Add employee dialog",async()=>{
 const page=await pageAt();
 for(const action of ["Close","Cancel","Escape"]){
  const dialog=await add(page);
  if(action==="Close")await dialog.getByRole("button",{name:"Close Add employee"}).click();
  else if(action==="Cancel")await dialog.getByRole("button",{name:"Cancel"}).click();
  else await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
 }
 await page.close();
});

test("dirty dialog confirms discard; declining preserves values after validation",async()=>{
 const page=await pageAt(),dialog=await add(page);
 await dialog.getByRole("textbox",{name:"First name"}).fill("Taylor");
 await dialog.getByRole("checkbox",{name:"Technician",exact:true}).check();
 await dialog.getByRole("checkbox",{name:"Invite this employee to the workspace"}).check();
 await dialog.getByRole("checkbox",{name:"Request technician capability after acceptance"}).check();
 await dialog.getByRole("button",{name:"Add employee",exact:true}).click();
 await dialog.getByText("Last name is required.").first().waitFor();
 await dialog.getByRole("button",{name:"Cancel"}).click();
 const confirmation=dialog.getByRole("alertdialog",{name:"Discard employee changes?"});
 await confirmation.waitFor();
 await confirmation.getByRole("button",{name:"Keep editing"}).click();
 assert.equal(await dialog.getByRole("textbox",{name:"First name"}).inputValue(),"Taylor");
 assert.equal(await dialog.getByRole("checkbox",{name:"Technician",exact:true}).isChecked(),true);
 assert.equal(await dialog.getByRole("checkbox",{name:"Request technician capability after acceptance"}).isChecked(),true);
 await dialog.getByRole("button",{name:"Close Add employee"}).click();
 await confirmation.getByRole("button",{name:"Discard changes"}).click();
 await dialog.waitFor({state:"hidden"});
 await page.close();
});

test("Escape opens dirty discard confirmation and can decline without losing input",async()=>{
 const page=await pageAt(),dialog=await add(page);
 await dialog.getByRole("textbox",{name:"First name"}).fill("Jordan");
 await page.keyboard.press("Escape");
 const confirmation=dialog.getByRole("alertdialog",{name:"Discard employee changes?"});
 await confirmation.waitFor();
 await page.keyboard.press("Escape");
 await confirmation.waitFor({state:"hidden"});
 assert.equal(await dialog.getByRole("textbox",{name:"First name"}).inputValue(),"Jordan");
 await page.keyboard.press("Escape");
 await confirmation.getByRole("button",{name:"Discard changes"}).click();
 await dialog.waitFor({state:"hidden"});
 await page.close();
});

test("successful save closes, refreshes, and prevents duplicate submissions",async()=>{
 const page=await pageAt(),dialog=await add(page);
 await dialog.getByRole("textbox",{name:"First name"}).fill("Taylor");
 await dialog.getByRole("textbox",{name:"Last name"}).fill("Rivera");
 await dialog.getByRole("button",{name:"Add employee",exact:true}).click({clickCount:2});
 await dialog.waitFor({state:"hidden"});
 assert.equal(await page.getByTestId("list-count").innerText(),"1");
 assert.equal(await page.getByTestId("submissions").innerText(),"1");
 assert.equal(await page.getByTestId("refreshes").innerText(),"1");
 await page.getByRole("status").getByText("Employee added without login access.").waitFor();
 await page.close();
});

for(const width of [375,390])test(`${width}px viewport keeps discard confirmation usable`,async()=>{
 const page=await pageAt(width),dialog=await add(page);
 await dialog.getByRole("textbox",{name:"First name"}).fill("Mobile");
 await dialog.getByRole("button",{name:"Cancel"}).click();
 const confirmation=dialog.getByRole("alertdialog",{name:"Discard employee changes?"});
 await confirmation.waitFor({state:"visible"});
 const box=await confirmation.boundingBox();
 assert.ok(box&&box.x>=0&&box.x+box.width<=width+1);
 await confirmation.getByRole("button",{name:"Discard changes"}).click();
 await dialog.waitFor({state:"hidden"});
 await page.close();
});
