import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {employeeOperationalPaymentState,jobDetailDataSchema} from "@servonas/shared";
import * as mobile from "../lib/mobileApi";
import * as options from "../lib/mobileJobResponseOptions";
import {mobileRentalSetupInstructions} from "../lib/mobileRentalSetupInstructions";

const tenant="00000000-0000-4000-8000-000000000001",jobId="00000000-0000-4000-8000-000000000002",
 customerId="00000000-0000-4000-8000-000000000003",itemId="00000000-0000-4000-8000-000000000004";
function handler(assignment:"primary"|"helper"|null,member=true){
 const calls:string[]=[];
 const workspace={id:tenant,displayName:"Synthetic",membershipRole:"staff",technicianEligible:true,
  availableCapabilities:mobile.mobileCapabilitiesFor("staff",true)};
 const db={
  from(table:string){
   calls.push(table);
   const q={select(){return q;},eq(){return q;},order(){return q;},limit:async()=>({data:[],error:null}),
    async maybeSingle(){
     if(table==="job_assignments")return {data:assignment?{assignment_role:assignment}:null,error:null};
     if(table==="jobs")return {data:{id:jobId,business_id:tenant,job_number:42,title:"Slide delivery",
      description:null,status:"scheduled",priority:"normal",starts_at:null,ends_at:null,arrival_window_start:null,arrival_window_end:null,
      customers:{id:customerId,first_name:"Taylor",last_name:"Example",phone:"6025550100"},services:null,service_locations:null,
      service_address:"123 Example",total_cents:98765},error:null};
     throw new Error(table);
    }};
   return q;
  },
  async rpc(name:string){calls.push(name);return {data:{payment_state:"outstanding_balance",collection_authorized:false,authorized_amount_cents:98765},error:null};}
 };
 const context={user:{id:"user"},supabase:db,workspaces:member?[workspace]:[],
  techniciansByBusinessId:new Map([[tenant,{id:"tech",employeeId:"employee"}]])} as unknown as mobile.MobileAuthorizationContext;
 const admin={from(table:string){calls.push("admin:"+table);const q={select(){return q;},eq(){return q;},
  async maybeSingle(){return {data:{id:"booking",tax_snapshot:{setupService:{version:2,serviceId:"rental_setup_service",
   offered:true,eligible:true,selected:true,name:"Setup",description:"Place tables",feeCents:54321,
   selectedProducts:[{inventoryItemId:itemId,quantity:2,unitRateCents:98765}]}}},error:null};},
  then(resolve:(value:unknown)=>unknown){return resolve({data:[{inventory_item_id:itemId,item_name_snapshot:"Table"}],error:null});}};
  return q;
 }};
 const response={mobileSuccess:(data:unknown)=>Response.json(data),mobileError:()=>Response.json({}, {status:405}),
  handleMobileApiError:(e:mobile.MobileApiError)=>Response.json({code:e.code},{status:e.status})};
 const modules:Record<string,unknown>={
  "@/lib/mobileJobResponseOptions":options,
  "@/lib/financial/completionCollectionAvailability":{completionCollectionAvailable:async()=>false},
  "@/lib/electricalOperations":{electricalOperations:()=>[],electricalPickupOperations:()=>[]},
  "@/lib/mobileRentalManifest":{loadMobileRentalManifest:async()=>({status:"ready",rentals:[],collection:[{name:"Table",quantity:2}],electrical:null})},
  "@/lib/mobileRentalSetupInstructions":{mobileRentalSetupInstructions},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>admin},
  "@servonas/shared":{employeeOperationalPaymentState,jobDetailDataSchema},
  "@/lib/mobileApi":{...mobile,createMobileAuthorizationContext:async()=>context},
  "@/lib/mobileApiResponse":response,
  "@/lib/jobs/workflowPolicy":{workflowEnforced:async()=>false,workflowTransitions:()=>[],technicianWorkflowTransitions:()=>["dispatched"]},
 };
 const source=readFileSync("app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts","utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,unknown>={};
 runInNewContext(code,{exports,require:(name:string)=>{if(!(name in modules))throw new Error(name);return modules[name];},
  URL,Response,Date,Promise,console,Number,String,Array,Boolean});
 const get=exports.GET as (request:Request,params:{params:Promise<{businessId:string;jobId:string}>})=>Promise<Response>;
 return {calls,get};
}
test("native assigned job returns operational setup and manifest without financial snapshots",async()=>{
 const f=handler("primary");
 const result=await f.get(new Request("http://localhost/job?scope=assigned&manifest=1&detailView=1"),
  {params:Promise.resolve({businessId:tenant,jobId})});
 assert.equal(result.status,200);
 const data=await result.json();
 assert.equal(data.assignment.role,"primary");assert.equal(data.job.customer.phone,"6025550100");
 assert.equal(data.rentalSetup.equipment[0].quantity,2);assert.equal(data.rentalManifest.collection[0].name,"Table");
 assert.doesNotMatch(JSON.stringify(data),/54321|98765|feeCents|unitRateCents|total_cents/);
 assert.equal(f.calls.includes("technician_operational_payment_summary_v2"),true);
 assert.equal(data.payment.state,"office_attention_required");
 assert.equal(data.payment.authorizedAmountCents,0);
});
test("unassigned and revoked workspace requests never initialize privileged job reads",async()=>{
 for(const f of [handler(null),handler("primary",false)]){
  const result=await f.get(new Request("http://localhost/job?scope=assigned&manifest=1&detailView=1"),
   {params:Promise.resolve({businessId:tenant,jobId})});
  assert.ok([403,404].includes(result.status));
  assert.equal(f.calls.some(c=>c.startsWith("admin:")),false);
 }
});
test("helper assignments cannot request primary lifecycle transitions",async()=>{
 const f=handler("helper");
 const result=await f.get(new Request("http://localhost/job?scope=assigned&detailView=1"),
  {params:Promise.resolve({businessId:tenant,jobId})});
 assert.equal(result.status,200);
 const data=await result.json();
 assert.deepEqual(data.assignment.allowedActions,["add_note"]);
 assert.deepEqual(data.permittedStatusTransitions,[]);
});
