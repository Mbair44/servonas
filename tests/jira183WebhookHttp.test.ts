import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import Stripe from "stripe";

test("authenticated local webhook retries failed work and rejects competing claims", {timeout:180000}, async()=>{
 const events=new Map<string,string>(); let fail=true; let hold=false; let release:()=>void=()=>{};
 let entered:()=>void=()=>{}; const waiting=new Promise<void>(r=>{entered=r});
 const requests:string[]=[];
 const mock=createServer(async(req,res)=>{
  let body="";for await(const chunk of req)body+=chunk;
  const url=new URL(req.url!,"http://localhost");requests.push(url.pathname+url.search);
  const reply=(status:number,data:unknown)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(data));};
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
   NEXT_PUBLIC_SUPABASE_URL:`http://127.0.0.1:${mockPort}`,SUPABASE_SERVICE_ROLE_KEY:"fixture-key",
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
 }finally{release();child.kill("SIGTERM");await new Promise<void>(r=>mock.close(()=>r()));}
});
