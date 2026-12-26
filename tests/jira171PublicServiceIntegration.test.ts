import test,{mock} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {formatBookingPush} from "../lib/bookingPush/format";
import {parseBookingNotification} from "../packages/shared/src/bookingNotification";

// The public action runs against a disposable native PostgreSQL database.
// Only ancillary services and non-confirmation queries are simulated.
test("public service action records customer confirmations and preserves pending and replay",async(t)=>{
 const bin=process.env.JIRA171_PSQL;
 const embedded=bin?null:new PGlite();
 t.after(async()=>{await embedded?.close();});
 if(embedded){
  for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql"])
   await embedded.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
 }
 const sql=async(statement:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",statement],{encoding:"utf8"}).trim();
  const result=await embedded!.exec(statement);
  const rows=result.at(-1)?.rows??[];
  return rows.map((r:any)=>Object.values(r).map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
 };
 const quote=(value:unknown)=>"'"+JSON.stringify(value).replace(/'/g,"''")+"'::jsonb";
 const business="10000000-0000-0000-0000-000000000071";
 const customer="20000000-0000-0000-0000-000000000071";
 const service="30000000-0000-0000-0000-000000000071";
 await sql("update booking_notification_control set enabled=false where singleton");
 await sql(`insert into businesses values ('${business}','Public fixture','UTC'); insert into customers values ('${customer}','${business}','Casey','Customer');`);
 let auto=true,submission=0,scheduled=0;
 const scheduleChecks:Promise<void>[]=[];
 const submissions=new Map<string,{id:string;job_id?:string}>();
 const uuid=(n:number)=>"70000000-0000-4000-8000-"+String(n).padStart(12,"0");
 const db={
  async rpc(name:string,p:any){
   assert.equal(name,"create_public_service_job_with_confirmation_origin");
   try{
    const row=JSON.parse(await sql(`select row_to_json(x) from create_public_service_job_with_confirmation_origin('${business}','${p.p_submission}',${quote(p.p_payload)}) x`));
    return {data:[row],error:null};
   }catch(error){return {data:null,error:{message:String(error)}};}
  },
  from(table:string){
   const filters:Record<string,any>={}; let operation="select",payload:any;
   const q:any={};
   for(const method of ["select","limit","order"])q[method]=()=>q;
   for(const method of ["eq","ilike","is","in"])q[method]=(key:string,value:any)=>{filters[key]=value;return q;};
   for(const method of ["insert","update","delete"])q[method]=(value:any)=>{operation=method;payload=value;return q;};
   const run=()=>{
    let data:any=null;
    if(table==="booking_settings")data={business_id:business,timezone:"UTC",auto_confirm:auto,collect_address:false,intake_questions:[]};
    else if(table==="services")data={id:service,name:"Fixture service",duration_minutes:60,price_amount:125};
    else if(table==="customers")data={id:customer,email:"casey@example.test",phone:"555"};
    else if(table==="public_booking_submissions"){
     if(operation==="insert"){data={id:uuid(++submission)};submissions.set(data.id,data);}
     else if(operation==="update"){data=submissions.get(filters.id);Object.assign(data??{},payload);}
     else if(filters.request_key)data=null;
     else if(filters.id)data=submissions.get(filters.id)??null;
    }else if(table==="jobs")data={id:filters.id};
    else if(table==="public_booking_events")data={};
    return {data,error:null};
   };
   q.maybeSingle=async()=>run();q.single=async()=>run();q.then=(resolve:any,reject:any)=>Promise.resolve().then(run).then(resolve,reject);
   return q;
  }
 };
 const moduleMock=(path:string,namedExports:Record<string,unknown>)=>mock.module(new URL("../"+path,import.meta.url),{namedExports});
 mock.module("next/navigation",{namedExports:{redirect:(url:string)=>{throw Error("REDIRECT "+url);}}});
 moduleMock("lib/supabaseAdmin.ts",{getSupabaseAdmin:()=>db});
 moduleMock("lib/publicAvailability.ts",{getAvailability:async()=>({"2031-07-11":["09:00"]})});
 moduleMock("lib/entitlements/service.ts",{getCapabilityAccess:async()=>({allowed:true})});
 moduleMock("lib/bookingPush/schedule.ts",{scheduleBookingPush:()=>{
  scheduled++;
  const expected=scheduled;
  scheduleChecks.push(sql(`select count(*) from booking_confirmation_events where business_id='${business}' and source='customer' and state='suppressed'`).then(count=>{
   assert.ok(Number(count)>=expected,"event committed before scheduling");
  }));
 }});
 moduleMock("lib/communications/emailService.ts",{EmailService:{bookingConfirmation:async()=>({ok:true}),bookingPending:async()=>({ok:true})}});
 moduleMock("lib/communications/smsService.ts",{SMSService:{bookingConfirmation:async()=>({ok:true}),bookingManagerNotification:async()=>({ok:true})}});
 moduleMock("lib/communications/jobNotificationService.ts",{JobNotificationService:{jobBooked:async()=>{},jobConfirmed:async()=>{}}});
 const {submitPublicBooking}=await import("../app/book/[businessSlug]/actions");
 const form=()=>{const f=new FormData();for(const [k,v] of Object.entries({serviceId:service,startsAt:"2031-07-11T09:00",firstName:"Casey",lastName:"Customer",email:"casey@example.test",phone:"5555551234",requestKey:uuid(submission+1)}))f.set(k,v);return f;};
 await assert.rejects(()=>submitPublicBooking("fixture",{},form()),/REDIRECT/);
 assert.equal(scheduled,1);
 assert.equal(await sql(`select count(*) from booking_confirmation_events e join jobs j on j.id=e.service_job_id and j.business_id=e.business_id where e.business_id='${business}' and e.source='customer' and e.actor_user_id is null and e.snapshot->>'totalCents'='12500' and j.status='confirmed'`),"1");
 const event=JSON.parse(await sql(`select row_to_json(e) from booking_confirmation_events e where business_id='${business}'`));
 const notice=formatBookingPush({businessId:business,bookingId:null,serviceJobId:event.service_job_id,snapshot:event.snapshot,financial:false,privacy:false});
 assert.match(notice.body,/Fixture service/);
 assert.doesNotMatch(notice.body,/125/);
 assert.deepEqual(parseBookingNotification(notice.data),notice.data);
 auto=false;
 await assert.rejects(()=>submitPublicBooking("fixture",{},form()),/REDIRECT/);
 assert.equal(scheduled,1);
 assert.equal(await sql(`select count(*) from booking_confirmation_events where business_id='${business}'`),"1");
 const pending=await sql(`select id from jobs where business_id='${business}' and status='pending'`);
 await sql(`select confirm_registered_service_job('${business}','${pending}','80000000-0000-4000-8000-000000000001','pending')`);
 assert.equal(await sql(`select count(*) from booking_confirmation_events where service_job_id='${pending}' and source='customer' and actor_user_id is null`),"1");
 const replay=JSON.parse(await sql(`select row_to_json(x) from create_public_service_job_with_confirmation_origin('${business}','${uuid(2)}','{"status":"confirmed"}') x`));
 assert.equal(replay.duplicate,true);
 assert.equal(await sql(`select count(*) from booking_confirmation_events where business_id='${business}'`),"2");
 await Promise.all(scheduleChecks);
});
