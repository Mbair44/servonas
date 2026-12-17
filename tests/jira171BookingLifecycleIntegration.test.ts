import test,{mock} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PGlite} from "@electric-sql/pglite";

// Exercise the shared application confirmation workflows with real transactions.
// The legacy mixed finalizer is a fixture; provider and communication calls are mocked.
test("service and mixed application workflows commit one attributed event before dispatch",async(t)=>{
 const bin=process.env.JIRA171_PSQL,embedded=bin?null:new PGlite();
 t.after(async()=>{await embedded?.close();});
 if(embedded)for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql"])
  await embedded.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
 const sql=async(statement:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",statement],{encoding:"utf8"}).trim();
  const result=await embedded!.exec(statement);
  return (result.at(-1)?.rows??[]).map((r:any)=>Object.values(r).map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
 };
 const q=(v:unknown)=>v==null?"null":"'"+String(v).replace(/'/g,"''")+"'";
 const json=(v:unknown)=>q(JSON.stringify(v))+"::jsonb";
 const business="10000000-0000-0000-0000-000000000072",actor="80000000-0000-4000-8000-000000000072";
 const booking="40000000-0000-4000-8000-000000000072",request="60000000-0000-4000-8000-000000000072";
 await sql(`insert into businesses(id,name,timezone) values('${business}','Lifecycle fixture','UTC');
 insert into bookings(id,business_id,booking_number,status,total_cents) values('${booking}','${business}',72,'pending_payment',5000);
 select register_booking_confirmation_origin('${business}','${booking}','customer',null);`);
 const checks:Promise<string>[]=[];
 const db={
  from:()=>{const chain:any={};for(const key of ["select","eq"])chain[key]=()=>chain;chain.maybeSingle=async()=>{
   // The workflow's read is backed by the current job state.
   const id=jobId;if(!id)return {data:null,error:null};
   const value=await sql(`select row_to_json(j) from (select id,status from jobs where id='${id}' and business_id='${business}') j`);
   return {data:value?JSON.parse(value):null,error:null};
  };return chain;},
  async rpc(name:string,p:any){
   let statement:string;
   if(name==="create_service_job_with_confirmation_origin")statement=`select row_to_json(x) from create_service_job_with_confirmation_origin(${q(p.p_business)},${q(p.p_actor)},${q(p.p_request)},${json(p.p_payload)}) x`;
   else if(name==="confirm_registered_service_job")statement=`select confirm_registered_service_job(${q(p.p_business)},${q(p.p_job)},${q(p.p_actor)},${q(p.p_expected)})`;
   else if(name==="finalize_mixed_checkout_with_confirmation_event")statement=`select finalize_mixed_checkout_with_confirmation_event(${q(p.p_business)},${q(p.p_booking)},${q(p.p_fingerprint)},${json(p.p_evidence)})`;
   else if(name==="attach_mixed_checkout_session"||name==="record_mixed_checkout_review")return {data:true,error:null};
   else if(name==="set_job_technicians")return {data:null,error:null};
   else throw Error(name);
   try{const value=await sql(statement);
    return {data:name==="create_service_job_with_confirmation_origin"?[JSON.parse(value)]:name==="confirm_registered_service_job"?value==="t"||value==="true":value,error:null};
   }catch(error){return {data:null,error};}
  }
 };
 let jobId:string|null=null;
 const moduleMock=(path:string,namedExports:Record<string,unknown>)=>mock.module(new URL("../"+path,import.meta.url),{namedExports});
 moduleMock("lib/supabaseAdmin.ts",{getSupabaseAdmin:()=>db});
 moduleMock("lib/bookingPush/schedule.ts",{scheduleBookingPush:()=>{checks.push(sql(`select count(*) from booking_confirmation_events where business_id='${business}'`));}});
 moduleMock("lib/communications/jobNotificationService.ts",{JobNotificationService:{jobBooked:async()=>{},jobConfirmed:async()=>{},technicianAssigned:async()=>{}}});
 moduleMock("lib/communications/rentalLifecycleSms.ts",{sendRentalLifecycleSms:async()=>{}});
 moduleMock("lib/financial/recurringBilling.ts",{processCompletedJobBilling:async()=>({ok:true})});
 const {createServiceJob}=await import("../lib/jobs/createServiceJob");
 const {changeJobStatusWorkflow}=await import("../lib/jobs/changeJobStatus");
 const {finalizeMixedInvoiceLater,reconcileMixedStripeSession}=await import("../lib/mixedCheckoutFinalization");
 const input={supabase:db as never,businessId:business,actorUserId:actor,requestKey:request,
  payload:{title:"Estimate service",status:"pending",subtotal:50,is_return_visit:false},technicianIds:[],primaryTechnicianId:null};
 const created=await createServiceJob(input);jobId=created.jobId;
 assert.equal(checks.length,0);
 await changeJobStatusWorkflow({supabase:db as never,businessId:business,actorUserId:actor,jobId:created.jobId,status:"confirmed",expectedCurrentStatus:"pending"});
 await changeJobStatusWorkflow({supabase:db as never,businessId:business,actorUserId:actor,jobId:created.jobId,status:"confirmed"});
 assert.equal(await sql(`select count(*) from booking_confirmation_events where service_job_id='${jobId}' and source='manual' and actor_user_id='${actor}'`),"1");
 await finalizeMixedInvoiceLater(db as never,{businessId:business,bookingId:booking},"fixture");
 await finalizeMixedInvoiceLater(db as never,{businessId:business,bookingId:booking},"fixture");
 assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${booking}' and source='customer' and actor_user_id is null`),"1");
 assert.deepEqual(await Promise.all(checks),["1","2","2"]);
 for(const [index,amount] of [2500,5000].entries()){
  const id="40000000-0000-4000-8000-00000000007"+(3+index);
  await sql(`insert into bookings(id,business_id,booking_number,status,total_cents) values('${id}','${business}',80,'pending_payment',5000);
   select register_booking_confirmation_origin('${business}','${id}','customer',null);`);
  const attempt={booking_id:id,business_id:business,quote_fingerprint:"fingerprint",account_id:"acct_fixture",
   stripe_key:"fixture",status:"submitted",created_at:"2026-12-01T00:00:00Z",submitted_at:"2026-12-01T00:00:00Z",
   session_id:"cs_fixture",session_parameters:null,accepted_quote:{currency:"USD" as const,depositCents:amount,totalCents:5000,taxCents:0,paymentAllocation:null}};
  const session={id:"cs_fixture",mode:"payment",currency:"usd",amount_total:amount,status:"complete",payment_status:"paid",
   metadata:{business_id:business,mixed_booking_id:id,mixed_quote_fingerprint:"fingerprint"},
   payment_intent:{id:"pi_fixture",status:"succeeded",amount_received:amount,currency:"usd",
    latest_charge:{id:"ch_fixture",payment_intent:"pi_fixture",amount_captured:amount,currency:"usd",captured:true,paid:true,amount_refunded:0,application_fee:null}}};
  const stripe={checkout:{sessions:{retrieve:async()=>session}}};
  await reconcileMixedStripeSession(db as never,stripe as never,attempt,"acct_fixture","cs_fixture");
  await reconcileMixedStripeSession(db as never,stripe as never,attempt,"acct_fixture","cs_fixture");
  assert.equal(await sql(`select count(*) from booking_confirmation_events where booking_id='${id}' and source='customer'`),"1");
 }
 assert.equal(checks.length,7);
 await Promise.all(checks);
});
