import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import Stripe from "stripe";

test("authenticated local webhook retries failed work and rejects competing claims", {timeout:180000}, async(t)=>{
 const events=new Map<string,string>(); let fail=true; let hold=false; let release:()=>void=()=>{};
 let entered:()=>void=()=>{}; const waiting=new Promise<void>(r=>{entered=r});
 const requests:string[]=[];
 const business="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002",job="00000000-0000-4000-8000-000000000003";
 const users:Record<string,string>={owner:"00000000-0000-4000-8000-000000000004",tech:"00000000-0000-4000-8000-000000000005",manager:"00000000-0000-4000-8000-000000000006"};
 let paid=false;
 const mock=createServer(async(req,res)=>{
  let body="";for await(const chunk of req)body+=chunk;
  const url=new URL(req.url!,"http://localhost");requests.push(url.pathname+url.search);
  const reply=(status:number,data:unknown)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(data));};
  const token=(req.headers.authorization??"").replace("Bearer ","").split(".")[0],user=users[token];
  if(url.pathname==="/auth/v1/user")return user?reply(200,{id:user,role:"authenticated",aud:"authenticated"}):reply(401,{message:"Invalid token"});
  if(user){
   if(url.pathname.endsWith("/business_members"))return reply(200,[{business_id:business,user_id:user,role:token==="tech"?"staff":token,businesses:{id:business,name:"Fixture",is_deleted:false}}]);
   if(url.pathname.endsWith("/technician_profiles"))return reply(200,token==="tech"?[{business_id:business,id:"tech-id",employee_id:"employee-id",is_active:true,is_technician:true,can_be_assigned_jobs:true}]:[]);
   if(url.pathname.endsWith("/employees"))return reply(200,token==="tech"?[{business_id:business,id:"employee-id",auth_user_id:user,is_active:true}]:[]);
   if(url.pathname.endsWith("/businesses")||url.pathname.endsWith("/bookings"))return reply(200,[]);
   if(url.pathname.endsWith("/job_assignments"))return reply(200,[{assignment_role:"primary"}]);
   if(url.pathname.endsWith("/jobs"))return reply(200,{id:job,business_id:business,job_number:139,title:"Fixture",description:null,status:"completed",priority:"normal",starts_at:null,ends_at:null,arrival_window_start:null,arrival_window_end:null,service_address:null,customers:null,services:null,service_locations:null});
   if(url.pathname.endsWith("/job_notes"))return reply(200,[]);
   if(url.pathname.endsWith("/rpc/mobile_payment_failure_dashboard"))return reply(200,{
    summary:{bookings:1,balanceCents:9250},failures:[{bookingId:other,jobId:job,reference:"139",
     balanceCents:9250,reason:"Insufficient funds",verifiedAt:"2026-12-25T00:00:00Z"}],uncertain:[]});
   if(url.pathname.endsWith("/rpc/job_workflow_enforced"))return reply(200,false);
   if(url.pathname.endsWith("/rpc/financial_authorization"))return reply(200,{ordinary:token==="owner",permission_admin:token==="owner"});
   if(url.pathname.endsWith("/rpc/technician_operational_payment_summary_v2"))return reply(200,{payment_state:paid?"fully_paid":"outstanding_balance",collection_authorized:false,authorized_amount_cents:0,permitted_methods:[]});
  }
  if(url.pathname.endsWith("/rpc/claim_invoice_webhook_event")){
   const x=JSON.parse(body),state=events.get(x.p_event);
   if(state==="processed"||state==="ignored")return reply(200,[{disposition:"done",event_id:x.p_event,claim_token:"token"}]);
   if(state==="processing")return reply(200,[{disposition:"busy",event_id:x.p_event,claim_token:null}]);
   events.set(x.p_event,"processing");return reply(200,[{disposition:"claimed",event_id:x.p_event,claim_token:"token"}]);
  }
  if(url.pathname.endsWith("/payments")){
   assert.match(url.search,/provider_account_id=eq\.acct_fixture/);
   if(hold){entered();await new Promise<void>(r=>{release=r});}
   if(fail){fail=false;return reply(400,{code:"fixture",message:"temporary fixture failure"});}
   return reply(200,[]);
  }
  if(url.pathname.endsWith("/payment_webhook_events")){
   const x=JSON.parse(body);const id=(url.searchParams.get("id")??"").replace("eq.","");
   events.set(id,x.processing_status);return reply(200,[]);
  }
  return reply(404,{message:"unexpected fixture request"});
 });
 await new Promise<void>(r=>mock.listen(0,"127.0.0.1",r));
 const mockPort=(mock.address() as {port:number}).port;
 const portServer=createServer();await new Promise<void>(r=>portServer.listen(0,"127.0.0.1",r));
 const port=(portServer.address() as {port:number}).port;await new Promise<void>(r=>portServer.close(()=>r()));
 const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port",String(port)],{
  env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1",
   NEXT_PUBLIC_SUPABASE_URL:`http://127.0.0.1:${mockPort}`,SUPABASE_SERVICE_ROLE_KEY:"fixture-key",NEXT_PUBLIC_SUPABASE_ANON_KEY:"fixture-key",
   STRIPE_SECRET_KEY:"sk_test_fixture",STRIPE_CONNECT_WEBHOOK_SECRET:"whsec_fixture",NEXT_PUBLIC_SITE_URL:`http://127.0.0.1:${port}`},
  stdio:["ignore","pipe","pipe"]
 });
 let output="";child.stdout.on("data",d=>{output=(output+d).slice(-6000)});child.stderr.on("data",d=>{output=(output+d).slice(-6000)});
 const stripe=new Stripe("sk_test_fixture"),url=`http://127.0.0.1:${port}/api/stripe/webhook`;
 const payload=(id:string,account?:string)=>JSON.stringify({id,object:"event",type:"payment_intent.payment_failed",created:Math.floor(Date.now()/1000),account,
  data:{object:{id:"pi_fixture",object:"payment_intent",metadata:{servonas_kind:"invoice_payment",payment_id:"payment_fixture"}}}});
 const send=(raw:string,secret="whsec_fixture")=>fetch(url,{method:"POST",headers:{"stripe-signature":stripe.webhooks.generateTestHeaderString({payload:raw,secret}),"content-type":"application/json"},body:raw});
 try{
  let ready=false;for(let i=0;i<120;i++){try{const r=await fetch(url,{method:"POST"});if(r.status===400){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready,output);
  assert.equal((await send(payload("evt_bad","acct_fixture"),"wrong")).status,400);
  assert.equal((await send(payload("evt_no_account"))).status,400);
  const raw=payload("evt_retry","acct_fixture");
  assert.equal((await send(raw)).status,500);assert.equal(events.get("evt_retry"),"failed");
  assert.equal((await send(raw)).status,200);assert.equal(events.get("evt_retry"),"ignored");
  assert.equal((await send(raw)).status,200);
  hold=true;const race=payload("evt_race","acct_fixture");const first=send(race);
  await waiting;assert.equal((await send(race)).status,503);release();assert.equal((await first).status,200);
  assert.ok(requests.some(x=>x.includes("provider_account_id=eq.acct_fixture")));
  await t.test("native job payment projections enforce workspace and role boundaries",async()=>{
   const base=`http://127.0.0.1:${port}/api/v1/mobile/businesses/`;
   const get=(path:string,token:string)=>fetch(base+path,{headers:{authorization:`Bearer ${token}.fixture.token`}});
   const path=`${business}/jobs/${job}?payment=1&detailView=1`;
   const before=await get(path,"owner");assert.equal(before.status,200,await before.clone().text());
   assert.equal((await before.json()).data.payment.state,"outstanding_balance");
   paid=true;
   const after=await get(path,"owner");assert.equal(after.status,200);const data=(await after.json()).data;
   assert.equal(data.payment.state,"fully_paid");assert.equal(data.job.status,"completed");
   assert.equal((await get(`${other}/jobs/${job}?payment=1`,"owner")).status,403);
   const tech=await get(`${business}/jobs/${job}?payment=1&detailView=1&scope=assigned`,"tech");
   assert.equal(tech.status,200,await tech.clone().text());assert.equal((await tech.json()).data.payment.state,"fully_paid");
   assert.equal((await get(`${business}/dashboard-financials`,"tech")).status,403);
   assert.equal((await get(`${business}/dashboard-financials`,"manager")).status,403);
   assert.equal((await get(path,"invalid")).status,401);
   const failures=await get(`${business}/payment-failures`,"owner");
   assert.equal(failures.status,200,await failures.clone().text());
   assert.equal((await failures.json()).data.summary.balanceCents,9250);
   assert.equal((await get(`${business}/payment-failures`,"manager")).status,403);
   assert.equal((await get(`${business}/payment-failures`,"tech")).status,403);
   assert.equal((await get(`${other}/payment-failures`,"owner")).status,403);
   assert.equal((await get(`${business}/payment-failures`,"invalid")).status,401);
  });
 }finally{release();child.kill("SIGTERM");await new Promise<void>(r=>mock.close(()=>r()));}
});
