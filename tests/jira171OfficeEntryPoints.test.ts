import test,{mock} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PGlite} from "@electric-sql/pglite";

test("Jira 171 web and mobile service creation and estimate conversion reach the shared confirmation",async(t)=>{
 const bin=process.env.JIRA171_PSQL,embedded=bin?null:new PGlite();
 t.after(async()=>{await embedded?.close();});
 if(embedded)for(const path of ["scripts/jira171_fixture.sql","supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql"])
  await embedded.exec(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
 const sql=async(s:string):Promise<string>=>{
  if(bin)return execFileSync(bin,["-X","-qAt","-v","ON_ERROR_STOP=1","-c",s],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  const result=await embedded!.exec(s);
  return (result.at(-1)?.rows??[]).map((r:any)=>Object.values(r).map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
 };
 const q=(v:unknown)=>v==null?"null":"'"+String(v).replace(/'/g,"''")+"'";
 const json=(v:unknown)=>q(JSON.stringify(v))+"::jsonb";
 const business="10000000-0000-4000-8000-000000000181",customer="20000000-0000-4000-8000-000000000181",
 actor="80000000-0000-4000-8000-000000000181",estimateId="60000000-0000-4000-8000-000000000181";
 await sql(`insert into businesses values('${business}','Office fixture','UTC');insert into customers values('${customer}','${business}','Test','Customer');`);
 const estimates:any={id:estimateId,business_id:business,customer_id:customer,status:"accepted",title:"Estimate repair",
  subtotal_cents:10000,fee_total_cents:0,tax_total_cents:0,discount_total_cents:0};
 const schedules:Promise<string>[]=[];
 const db:any={async rpc(name:string,p:any){
  if(name==="set_job_technicians")return {data:null,error:null};
  let statement:string;
  if(name==="create_service_job_with_confirmation_origin")statement=`select row_to_json(x) from create_service_job_with_confirmation_origin(${q(p.p_business)},${q(p.p_actor)},${q(p.p_request)},${json(p.p_payload)}) x`;
  else if(name==="confirm_registered_service_job")statement=`select confirm_registered_service_job(${q(p.p_business)},${q(p.p_job)},${q(p.p_actor)},${q(p.p_expected)})`;
  else throw Error(name);
  try{const v=await sql(statement);return {data:name==="create_service_job_with_confirmation_origin"?[JSON.parse(v)]:["t","true"].includes(v),error:null};}
  catch(error){return {data:null,error};}
 },from(table:string){
  const filters:Record<string,any>={};let mode="select",value:any;
  const chain:any={};chain.select=()=>chain;chain.eq=(k:string,v:any)=>{filters[k]=v;return chain;};
  chain.update=(v:any)=>{mode="update";value=v;return chain;};chain.insert=()=>{mode="insert";return chain;};
  const run=async()=>{
   if(table==="customers")return {data:filters.id===customer&&filters.business_id===business?{id:customer}:null,error:null};
   if(table==="businesses")return {data:{id:business,timezone:"UTC"},error:null};
   if(table==="estimates"){if(mode==="update")Object.assign(estimates,value);return {data:estimates,error:null};}
   if(table==="estimate_events")return {data:null,error:null};
   if(table==="jobs"){
    const cond=Object.entries(filters).map(([k,v])=>`"${k}"=${q(v)}`).join(" and ");
    const v=await sql(`select row_to_json(j) from (select * from jobs where ${cond||"true"}) j`);
    return {data:v?JSON.parse(v):null,error:null};
   }
   return {data:null,error:null};
  };
  chain.maybeSingle=chain.single=run;chain.then=(a:any,b:any)=>run().then(a,b);return chain;
 }};
 const context:any={supabase:db,business:{id:business,timezone:"UTC"},user:{id:actor},role:"owner"};
 const moduleMock=(path:string,namedExports:Record<string,unknown>)=>mock.module(new URL("../"+path,import.meta.url),{namedExports});
 const mobileApi=await import("../lib/mobileApi");
 moduleMock("lib/mobileApi.ts",{...mobileApi,createMobileAuthorizationContext:async()=>({
  supabase:db,user:{id:actor},workspaces:[{id:business,membershipRole:"owner"}],techniciansByBusinessId:new Map()
 })});
 moduleMock("lib/workspace.ts",{requireWorkspaceCapability:async()=>context});
 moduleMock("lib/supabaseAdmin.ts",{getSupabaseAdmin:()=>db});
 moduleMock("lib/bookingPush/schedule.ts",{scheduleBookingPush:()=>schedules.push(sql(`select count(*) from booking_confirmation_events where business_id='${business}'`))});
 moduleMock("lib/communications/jobNotificationService.ts",{JobNotificationService:{jobBooked:async()=>{},jobConfirmed:async()=>{}}});
 moduleMock("lib/communications/rentalLifecycleSms.ts",{sendRentalLifecycleSms:async()=>{}});
 moduleMock("lib/financial/recurringBilling.ts",{processCompletedJobBilling:async()=>({ok:true})});
 mock.module("next/navigation",{namedExports:{redirect:(url:string)=>{throw Error("REDIRECT "+url);}}});
 mock.module("next/cache",{namedExports:{revalidatePath:()=>{}}});
 const {createJob}=await import("../app/app/[businessSlug]/jobs/actions");
 const {POST}=await import("../app/api/v1/mobile/businesses/[businessId]/service-jobs/route");
 const {convertEstimateToJob}=await import("../app/app/[businessSlug]/estimates/actions");
 const {changeJobStatusWorkflow}=await import("../lib/jobs/changeJobStatus");
 const count=()=>sql(`select count(*) from booking_confirmation_events where business_id='${business}'`);
 const form=(id:string,status:string)=>{const f=new FormData();for(const [k,v] of Object.entries({requestKey:id,customerId:customer,title:"Office repair",status,priority:"normal",paymentStatus:"unpaid",subtotal:"0",taxAmount:"0",discountAmount:"0"}))f.set(k,v);return f;};
 const webKey="60000000-0000-4000-8000-000000000182";
 await assert.rejects(()=>createJob("fixture",{},form(webKey,"pending")),/REDIRECT/);
 assert.equal(await count(),"0");
 const webJob=await sql(`select id from jobs where request_key='${webKey}'`);
 await changeJobStatusWorkflow({supabase:db,businessId:business,actorUserId:actor,jobId:webJob,status:"confirmed"});
 assert.equal(await count(),"1");
 const mobileKey="60000000-0000-4000-8000-000000000183";
 const mobileBody={idempotencyKey:mobileKey,customerId:customer,title:"Mobile repair",status:"confirmed",priority:"normal",paymentStatus:"unpaid",subtotalCents:0,taxCents:0,discountCents:0};
 const request=()=>new Request("https://fixture.test",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(mobileBody)});
 const response=await POST(request(),{params:Promise.resolve({businessId:business})});
 const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));
 assert.equal(await count(),"2");
 const replay=await POST(request(),{params:Promise.resolve({businessId:business})});assert.equal(replay.status,200);
 assert.equal(await count(),"2");
 await assert.rejects(()=>convertEstimateToJob("fixture",estimateId),/REDIRECT/);
 assert.equal(await count(),"2");
 const estimateJob=estimates.converted_job_id;assert.ok(estimateJob);
 await assert.rejects(()=>convertEstimateToJob("fixture",estimateId),/REDIRECT/);
 await changeJobStatusWorkflow({supabase:db,businessId:business,actorUserId:actor,jobId:estimateJob,status:"confirmed"});
 assert.equal(await count(),"3");
 assert.equal(await sql(`select count(*) from booking_confirmation_events where business_id='${business}' and source='manual' and actor_user_id='${actor}'`),"3");
 assert.ok((await Promise.all(schedules)).every(v=>Number(v)>0));
});
