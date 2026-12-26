import test,{mock} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PGlite} from "@electric-sql/pglite";
import {formatBookingPush} from "../lib/bookingPush/format";
import {parseBookingNotification} from "../packages/shared/src/bookingNotification";
import {NextRequest} from "next/server";
import {middleware} from "../middleware";

test("appointment links suppress referrers and use the private public shell",async()=>{
 const response=await middleware(new NextRequest("https://servonas.com/appointment/"+"a".repeat(43)));
 assert.equal(response.headers.get("referrer-policy"),"no-referrer");
 assert.match(response.headers.get("cache-control")??"",/no-store/);
 assert.equal(response.headers.get("x-middleware-request-x-servonas-private-appointment"),"true");
 assert.equal(response.headers.get("x-middleware-request-x-servonas-public-shell"),"bare");
});

test("Jira 171 appointment application acceptance and missed-call lifecycle",async(t)=>{
 const bin=process.env.JIRA171_PSQL,embedded=bin?null:new PGlite();
 t.after(async()=>{await embedded?.close();});
 if(embedded)for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql",
  "scripts/jira171_appointment_fixture.sql","supabase/migrations/20261217013000_jira171_appointment_acceptance.sql"])
  await embedded.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
 const sql=async(statement:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",statement],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  const result=await embedded!.exec(statement);
  return (result.at(-1)?.rows??[]).map((r:any)=>Object.values(r).map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
 };
 const q=(v:unknown)=>v==null?"null":"'"+String(v).replace(/'/g,"''")+"'";
 const json=(v:unknown)=>q(JSON.stringify(v))+"::jsonb";
 const business="10000000-0000-4000-8000-000000000171",customer="20000000-0000-4000-8000-000000000171",
  actor="80000000-0000-4000-8000-000000000171",leadId="60000000-0000-4000-8000-000000000171",
  request="60000000-0000-4000-8000-000000000172",location="30000000-0000-4000-8000-000000000171";
 const start=new Date();start.setUTCDate(start.getUTCDate()+5);start.setUTCHours(12,0,0,0);
 const end=new Date(start.getTime()+3600000),later=new Date(start.getTime()+7200000);
 await sql(`insert into businesses values('${business}','Appointment fixture','UTC');
 insert into customers values('${customer}','${business}','Test','Customer');
 insert into booking_settings(business_id,timezone,auto_confirm) values('${business}','UTC',true);
 insert into booking_availability select '${business}',n,'00:00'::time,'23:59'::time,true from generate_series(0,6) n;
 insert into business_missed_call_settings values('${business}',true,true);`);
 const rpcCalls:string[]=[],dispatches:Promise<string>[]=[],sent:string[]=[];
 const db:any={async rpc(name:string,p:any){
  rpcCalls.push(name);let statement:string;
  if(name==="create_booking_appointment_offer")statement=`select row_to_json(x) from create_booking_appointment_offer(${q(p.p_business)},${q(p.p_request)},${q(p.p_source)},${q(p.p_actor)},${q(p.p_channel)},${json(p.p_payload)},${q(p.p_hash)}) x`;
  else if(name==="resolve_booking_appointment_offer")statement=`select resolve_booking_appointment_offer(${q(p.p_hash)},${p.p_accept})`;
  else if(name==="get_booking_appointment_offer")statement=`select get_booking_appointment_offer(${q(p.p_hash)})`;
  else throw Error(name);
  try{const value=await sql(statement);return {data:name==="create_booking_appointment_offer"?[JSON.parse(value)]:
   name==="get_booking_appointment_offer"?(value?JSON.parse(value):null):value,error:null};}
  catch(error){return {data:null,error};}
 }};
 const lead:any={id:leadId,business_id:business,customer_id:customer,job_id:null,from_phone_e164:"+16025550100",
  to_phone_e164:"+16025550101",lead_status:"new",conversation_status:"active",customer_name:null,service_address:null,
  issue_summary:null,urgency:"normal",requested_start_at:null,extracted_data:{},alerted_at:null};
 const messages:any[]=[];
 const tables:Record<string,any[]>={
  missed_call_recovery_leads:[lead],missed_call_recovery_messages:messages,
  business_missed_call_settings:[{business_id:business,ai_enabled:true,ai_instructions:"",booking_enabled:true}],
  businesses:[{id:business,name:"Appointment fixture",timezone:"UTC"}],
  services:[{id:"90000000-0000-4000-8000-000000000171",business_id:business,name:"Repair",active:true,is_deleted:false,duration_minutes:60,price_amount:50}],
  booking_availability:[{business_id:business,weekday:start.getUTCDay(),active:true,start_time:"00:00:00",end_time:"23:59:00"}],
  service_locations:[{id:location,business_id:business,customer_id:customer,street_address:"123 Main",city:"Phoenix",state:"AZ",postal_code:"85001"}],
  customers:[{id:customer,business_id:business,first_name:"Test",last_name:"Customer"}],jobs:[]
 };
 db.from=(table:string)=>{
  const filters:((r:any)=>boolean)[]=[]; let mode="select",value:any,one=false,head=false;
  const chain:any={};
  chain.select=(_s?:string,opts?:any)=>{head=!!opts?.head;return chain;};
  chain.eq=(k:string,v:any)=>{filters.push(r=>r[k]===v);return chain;};
  chain.in=(k:string,v:any[])=>{filters.push(r=>v.includes(r[k]));return chain;};
  chain.lt=(k:string,v:any)=>{filters.push(r=>r[k]<v);return chain;};
  chain.gt=(k:string,v:any)=>{filters.push(r=>r[k]>v);return chain;};
  chain.not=()=>chain;chain.order=()=>chain;chain.limit=()=>chain;
  chain.single=chain.maybeSingle=()=>{one=true;return chain;};
  chain.insert=(v:any)=>{mode="insert";value=v;return chain;};
  chain.update=(v:any)=>{mode="update";value=v;return chain;};
  chain.then=(resolve:any,reject:any)=>Promise.resolve().then(()=>{
   const rows=tables[table]??(tables[table]=[]);let found=rows.filter(r=>filters.every(f=>f(r)));
   if(mode==="insert"){const row={id:crypto.randomUUID(),...(table==="missed_call_recovery_messages"?{provider:"twilio"}:{}),...value};rows.push(row);found=[row];}
   if(mode==="update")for(const r of found)Object.assign(r,value);
   return {data:head?null:one?(found[0]??null):found,count:found.length,error:null};
  }).then(resolve,reject);
  return chain;
 };
 const moduleMock=(path:string,namedExports:Record<string,unknown>)=>mock.module(new URL("../"+path,import.meta.url),{namedExports});
 moduleMock("lib/supabaseAdmin.ts",{getSupabaseAdmin:()=>db});
 moduleMock("lib/jobScheduling.ts",{validateJobSchedule:async()=>null});
 moduleMock("lib/bookingPush/schedule.ts",{scheduleBookingPush:()=>dispatches.push(sql(`select count(*) from booking_confirmation_events where business_id='${business}'`))});
 moduleMock("lib/communications/twilioMessage.ts",{sendTwilioMessage:async({body}:any)=>{sent.push(body);return {sid:"fixture"};}});
 moduleMock("lib/twilio/access.ts",{isBusinessTwilioEnabled:async()=>true});
 const oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY,oldOpen=process.env.OPENAI_API_KEY;
 process.env.SUPABASE_SERVICE_ROLE_KEY="fixture-secret";process.env.OPENAI_API_KEY="fixture";
 t.after(()=>{if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;
  if(oldOpen===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldOpen;});
 const aiConfirmed=true;
 t.mock.method(globalThis,"fetch",async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({
  reply:"Your booking is confirmed",customer_name:"Test Customer",service_address:"123 Main Phoenix AZ 85001",issue_summary:"Repair",
  urgency:"normal",requested_start_at:start.toISOString(),service_query:"Repair",booking_confirmed:aiConfirmed,qualified:true,lost:false})}}]})}) as any);
 const {advanceMissedCallConversation}=await import("../lib/missedCallRecovery");
 const {appointmentOfferToken}=await import("../lib/bookingPush/appointmentOffer");
 const {respondToAppointment}=await import("../app/appointment/[token]/actions");
 // The Next redirect throws after the committed action. Inspect the redirect destination.
 const respond=async(token:string,choice:string)=>{
  const form=new FormData();form.set("token",token);form.set("choice",choice);
  try{await respondToAppointment(form);}catch(e:any){if(!String(e?.digest??e).includes("NEXT_REDIRECT"))throw e;}
 };
 const count=()=>sql(`select count(*) from booking_confirmation_events where business_id='${business}'`);
 await advanceMissedCallConversation(db,{businessId:business,customerId:customer,providerMessageId:"in-1",body:"Tuesday works"});
 assert.equal(await count(),"0");assert.match(sent[0],/pending/);assert.doesNotMatch(sent[0],/you.re booked/i);
 assert.ok(lead.job_id);const missedJob=lead.job_id,token=appointmentOfferToken(business,leadId);
 await assert.rejects(()=>sql(`select confirm_registered_service_job('${business}','${missedJob}',null,'pending')`));
 assert.equal(await count(),"0");
 assert.deepEqual(await advanceMissedCallConversation(db,{businessId:business,customerId:customer,providerMessageId:"in-1",body:"Tuesday works"}),{duplicate:true});
 await advanceMissedCallConversation(db,{businessId:business,customerId:customer,providerMessageId:"in-2",body:"Thanks"});
 assert.equal(await sql(`select count(*) from jobs where business_id='${business}'`),"1");
 await sql(`insert into invoices values('${business}','${missedJob}',false,'open',2500,0)`);
 await respond(token,"accept");assert.equal(await count(),"0");
 assert.ok(["t","true"].includes(await sql(`select accepted_at is not null from booking_appointment_offers where job_id='${missedJob}'`)));
 await sql(`update invoices set amount_paid_cents=2500 where business_id='${business}'`);
 await respond(token,"accept");assert.equal(await count(),"1");
 await respond(token,"accept");assert.equal(await count(),"1");
 assert.equal(await sql(`select source from booking_confirmation_events where service_job_id='${missedJob}'`),"customer");
 const event=JSON.parse(await sql(`select row_to_json(e) from booking_confirmation_events e where service_job_id='${missedJob}'`));
 const notification=formatBookingPush({businessId:business,bookingId:null,serviceJobId:missedJob,snapshot:event.snapshot,financial:false,privacy:false});
 assert.match(notification.body,/Repair/);assert.doesNotMatch(notification.body,/50\.00/);
 assert.deepEqual(parseBookingNotification(notification.data),notification.data);
 await advanceMissedCallConversation(db,{businessId:business,customerId:customer,providerMessageId:"in-3",body:"Is it confirmed?"});
 assert.match(sent.at(-1)!,/confirmed/);
 const {executeAssistantTool}=await import("../lib/assistant/tools");
 const context:any={supabase:db,business:{id:business,name:"Fixture",slug:"fixture",timezone:"UTC"},user:{id:actor},role:"owner",
  conversationId:"fixture",channel:"web",requestId:request};
 const args={customerId:customer,title:"Repair",startsAt:later.toISOString(),durationMinutes:60};
 const proposed=await executeAssistantTool("createAppointment",context,args);
 const job=(proposed.data as any).jobId,assistantToken=appointmentOfferToken(business,request);
 assert.equal(await count(),"1");
 await executeAssistantTool("createAppointment",context,args);
 await sql(`update booking_settings set auto_confirm=false where business_id='${business}'`);
 await respond(assistantToken,"accept");assert.equal(await count(),"1");
 await sql(`update booking_settings set auto_confirm=true where business_id='${business}'`);
 await respond(assistantToken,"accept");assert.equal(await count(),"2");
 assert.equal(await sql(`select source||':'||actor_user_id::text from booking_confirmation_events where service_job_id='${job}'`),"manual:"+actor);
 assert.equal(await sql(`select count(*) from booking_confirmation_events where service_job_id='${job}'`),"1");
 await respond(assistantToken,"accept");assert.equal(await count(),"2");
 const nextId="60000000-0000-4000-8000-000000000173",nextStart=new Date(later.getTime()+7200000);
 context.requestId=nextId;
 await executeAssistantTool("createAppointment",context,{...args,startsAt:nextStart.toISOString()});
 const declineToken=appointmentOfferToken(business,nextId);
 await respond(declineToken,"decline");await respond(declineToken,"accept");assert.equal(await count(),"2");
 const failId="60000000-0000-4000-8000-000000000174";
 context.requestId=failId;
 await executeAssistantTool("createAppointment",context,{...args,startsAt:nextStart.toISOString()});
 await sql(`insert into booking_blackouts values('${business}',${q(nextStart.toISOString())},${q(new Date(nextStart.getTime()+3600000).toISOString())})`);
 try{await respond(appointmentOfferToken(business,failId),"accept");}catch(e){throw e;}
 assert.equal(await count(),"2");
 await sql(`update jobs set starts_at=starts_at+interval '1 day',ends_at=ends_at+interval '1 day' where id='${job}';
 update jobs set status='canceled' where id='${job}'; update jobs set status='confirmed' where id='${job}';`);
 assert.equal(await count(),"2");
 assert.ok(dispatches.length>=2);assert.ok((await Promise.all(dispatches)).every(v=>Number(v)>=1));
 assert.ok(rpcCalls.includes("resolve_booking_appointment_offer"));
});
