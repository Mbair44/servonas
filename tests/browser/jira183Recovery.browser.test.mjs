import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {chromium} from "playwright-core";

test("synthetic completed booking displays recovery and clears scheduled messaging after payment",{timeout:180000},async()=>{
 const booking={booking_number:139,status:"completed",job_id:"job",business_id:"business",customer_id:"customer",
  subtotal_cents:18500,discount_cents:0,tax_cents:0,delivery_fee_cents:0,total_cents:18500,amount_paid_cents:9250,
  refunded_cents:0,balance_due_cents:9250,balance_charge_scheduled_for:"2026-12-25T18:00:00Z",
  updated_at:"2026-12-25T18:00:00Z",event_start_time:"12:00",event_end_time:"16:00"};
 const mock=createServer((req,res)=>{
  const path=new URL(req.url,"http://localhost").pathname.split("/").pop();
  const object=String(req.headers.accept??"").includes("vnd.pgrst.object");
  const rows={booking_manage_tokens:{booking_id:"booking",business_id:"business"},bookings:booking,
   businesses:{name:"Synthetic Rental",timezone:"America/Phoenix"},customers:{first_name:"Test",last_name:"Customer"},
   jobs:{starts_at:"2026-12-25T18:00:00Z",ends_at:"2026-12-25T22:00:00Z"}};
  res.writeHead(200,{"content-type":"application/json"});
  res.end(JSON.stringify(req.method==="PATCH"?null:object?(rows[path]??null):(rows[path]?[rows[path]]:[])));
 });
 await new Promise(r=>mock.listen(0,"127.0.0.1",r));
 const socket=createServer();await new Promise(r=>socket.listen(0,"127.0.0.1",r));
 const port=socket.address().port;await new Promise(r=>socket.close(r));
 const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port",String(port)],{
  env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1",
   NEXT_PUBLIC_SUPABASE_URL:`http://127.0.0.1:${mock.address().port}`,SUPABASE_SERVICE_ROLE_KEY:"fixture-key"},
  stdio:"ignore"});
 let browser;
 try{
  const url=`http://127.0.0.1:${port}/manage-booking/${"a".repeat(43)}`;
  let ready=false;for(let i=0;i<120;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready,"local Manage Booking page unavailable");
  browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
  for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
   const page=await browser.newPage({viewport});await page.goto(url);
   await page.getByRole("button",{name:"Pay $92.50 now"}).waitFor();
   booking.amount_paid_cents=18500;booking.balance_due_cents=0;booking.balance_charge_scheduled_for=null;
   await page.reload();await page.getByText("Paid in full",{exact:true}).waitFor();
   assert.equal(await page.getByText("Scheduled payment",{exact:true}).count(),0);
   assert.equal(await page.getByRole("button",{name:/Pay .* now/}).count(),0);
   await page.close();booking.amount_paid_cents=9250;booking.balance_due_cents=9250;
  }
 }finally{await browser?.close();child.kill("SIGTERM");await new Promise(r=>mock.close(r));}
});
