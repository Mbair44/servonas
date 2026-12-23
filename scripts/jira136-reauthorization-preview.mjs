// Synthetic, offline screenshots of the production UI components. No provider calls.
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {readFile,mkdir,mkdtemp,writeFile} from "node:fs/promises";
import {spawn} from "node:child_process";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
const require=createRequire(import.meta.url);
const esbuild=require(process.env.JIRA136_ESBUILD_PATH||"esbuild");
const root=resolve(import.meta.dirname,".."),out=resolve(process.argv[2]||"docs/jira-136-reauthorization");
const chrome=process.env.CHROME_BIN;
if(!chrome)throw new Error("Set CHROME_BIN.");
const temp=await mkdtemp(join(tmpdir(),"jira136-preview-"));
await mkdir(out,{recursive:true});
const entry=join(temp,"entry.tsx");
await writeFile(entry,`
import React from "react";
import {createRoot} from "react-dom/client";
import {BookingPaymentAuthorizationControls} from "${root}/components/BookingPaymentAuthorizationControls";
import {CustomerPaymentAuthorization} from "${root}/components/CustomerPaymentAuthorization";
const customer=location.pathname==="/customer";
createRoot(document.getElementById("root")!).render(customer?
 <main className="manage-booking-portal"><div className="manage-booking-shell">
 <header className="manage-booking-header"><p>Manage booking</p><div><strong>Example Rentals</strong><span>Reservation #9001</span></div></header>
 <section className="manage-booking-card"><h2>Your rental</h2><div className="manage-booking-items"><div><strong>Tables</strong><span>Qty 4</span></div><div><strong>Chairs</strong><span>Qty 20</span></div><div><strong>Portable heater</strong><span>Qty 1</span></div></div></section>
 <section className="manage-booking-card manage-booking-payment"><h2>Payment</h2><dl><div><dt>Total</dt><dd>$120.00</dd></div><div><dt>Paid</dt><dd>$30.00</dd></div><div className="manage-booking-remaining"><dt>Remaining balance</dt><dd>$90.00</dd></div></dl></section>
 <CustomerPaymentAuthorization token="synthetic" requestId="synthetic" amount={9000} date="December 25, 2026 at 11:59 PM (America/Phoenix)" card={{brand:"Visa",last4:"4242"}}/>
 </div></main>:
 <main style={{maxWidth:880,margin:"40px auto",padding:24}}><p style={{color:"#667085",fontWeight:600}}>Example Rentals / Jobs / #9002</p>
 <h1 style={{fontSize:32}}>Booking #9001</h1><section className="workspace-panel"><h2>Rental items</h2><p>4 tables · 20 chairs · 1 portable heater</p><p>Remaining balance <strong>$90.00</strong></p></section>
 <BookingPaymentAuthorizationControls slug="synthetic" bookingId="synthetic" afterAmendment/>
 </main>);
`);
const result=await esbuild.build({entryPoints:[entry],outfile:join(temp,"bundle.js"),bundle:true,write:false,jsx:"automatic",platform:"browser",
 nodePaths:[join(root,"node_modules")],define:{"process.env.NODE_ENV":'"production"'},
 plugins:[{name:"offline-actions",setup(build){
  build.onResolve({filter:/paymentAuthorizationActions$/},()=>({path:"actions",namespace:"mock"}));
  build.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:
   'export async function bookingAuthorizationStatus(){return {status:"Manual payment required",amount:9000,date:null}};export async function chooseBookingCollection(){throw Error("Offline preview")}',loader:"js"}));
 }}]});
const css=await readFile(join(root,"app/globals.css"));
const js=result.outputFiles.find(f=>f.path.endsWith(".js")).contents;
const server=createServer((req,res)=>{
 if(req.url==="/bundle.js"){res.setHeader("Content-Type","text/javascript");res.end(js);}
 else if(req.url==="/style.css"){res.setHeader("Content-Type","text/css");res.end(css);}
 else{res.setHeader("Content-Type","text/html");res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body style="background:#f7f9fc"><div id="root"></div><script src="/bundle.js"></script></body></html>');}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const port=server.address().port;
try{
 for(const [page,size] of [["admin","1100,850"],["customer","760,1100"]]){
  await new Promise((resolve,reject)=>{
   const child=spawn(chrome,["--headless=new","--disable-gpu","--no-first-run","--disable-background-networking",
    "--disable-extensions","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
    `--user-data-dir=${join(temp,page)}`,"--virtual-time-budget=2500",`--window-size=${size}`,
    `--screenshot=${join(out,page+".png")}`,`http://127.0.0.1:${port}/${page}`],{stdio:"ignore"});
   const timer=setTimeout(()=>{child.kill();reject(new Error("Chrome screenshot timed out"));},30000);
   child.on("exit",code=>{clearTimeout(timer);code===0?resolve():reject(new Error("Chrome exit "+code));});
  });
 }
}finally{server.close();}
