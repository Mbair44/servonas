import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as operations from "../lib/electricalOperations.ts";
import * as setupInstructions from "../lib/mobileRentalSetupInstructions.ts";
import * as workflowPolicy from "../lib/jobs/workflowPolicy.ts";
import * as jobResponseOptions from "../lib/mobileJobResponseOptions.ts";
import {electricalSnapshot,type ElectricalSnapshot} from "../lib/electricalRequirements.ts";
import {buildRentalEquipmentManifest} from "../lib/rentalEquipmentManifest.ts";
import {jobDetailDataSchema,employeeOperationalPaymentState} from "../packages/shared/src/index.ts";
import * as auth from "../lib/mobileApi.ts";

function moduleWith<T>(path:string,dependencies:Record<string,unknown>):T {
 const exports={};
 const source=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX
 }}).outputText;
 runInNewContext(source,{exports,require:(name:string)=>{
  if(!(name in dependencies))throw Error("Unexpected dependency "+name);
  return dependencies[name];
 },Request,Response,URL,console});
 return exports as T;
}
const business="00000000-0000-4000-8000-000000000001";
const other="00000000-0000-4000-8000-000000000002";
const job="00000000-0000-4000-8000-000000000003";
type Fixture={name:string;outlets:number|null;profile:string;generator?:boolean;snapshot?:ElectricalSnapshot};
function fixture(config:Fixture){
 const lines=[{id:"line",inventory_item_id:"listing",quantity:1,item_name_snapshot:config.name,
  inventory_items:{id:"listing",name:config.name,power_outlets_required:config.outlets}}];
 const manifest=buildRentalEquipmentManifest({items:lines,allocations:[
  {booking_item_id:"line",listing_inventory_item_id:"listing",resource_inventory_item_id:"one",quantity:1,resource_name_snapshot:"Primary"},
  {booking_item_id:"line",listing_inventory_item_id:"listing",resource_inventory_item_id:"two",quantity:1,resource_name_snapshot:"Secondary"},
 ],bundle:null,selection:null,accessories:config.generator?[{kind:"generator",identifier:"gen",name:"Generator 5000",quantity:1,imageUrl:null}]:[],
 photos:new Map(),progress:[],taxSnapshot:{privateTax:123},pickupAt:null,editable:true});
 const calls:string[]=[];
 const db={from(table:string){
  let tenant="";
  const q={select:()=>q,eq:(key:string,value:string)=>{if(key==="business_id")tenant=value;return q;},
   in:()=>q,maybeSingle:async()=>({data:tenant===business&&table==="bookings"?{
    booking_items:lines,electrical_snapshot:config.snapshot??null,power_selection:"electricity",total_cents:999999
   }:null,error:null}),
   then:(resolve:(v:unknown)=>void)=>resolve({data:tenant===business&&table==="rental_power_profiles"?
    [{inventory_item_id:"listing",state:config.profile}]:[],error:null})};
  return q;
 }};
 const op=moduleWith<typeof import("../lib/operationalElectricalServer.ts")>("lib/operationalElectricalServer.ts",{
  "./supabaseAdmin":{getSupabaseAdmin:()=>db},"./electricalOperations":operations
 });
 const mobile=moduleWith<typeof import("../lib/mobileRentalManifest.ts")>("lib/mobileRentalManifest.ts",{
  "./supabaseAdmin":{getSupabaseAdmin:()=>db},"./operationalElectricalServer":op,
  "./rentalEquipmentManifestServer":{readAuthorizedRentalManifest:async(scope:{businessId:string;jobId:string})=>{
   calls.push(scope.businessId+":"+scope.jobId);return scope.businessId===business&&scope.jobId===job?manifest:null;
  }}
 });
 return {load:mobile.loadMobileRentalManifest,calls};
}
test("job 137 projection distinguishes accepted rental from physical resources and known outlets",async()=>{
 const f=fixture({name:"Mega Obstacle Course & Slide",outlets:2,profile:"powered"});
 const m=await f.load(business,job);
 assert.equal(m?.status,"ready"); if(m?.status!=="ready")return;
 assert.equal(m.rentals.length,1);assert.equal(m.rentals[0].quantity,1);
 assert.equal(m.rentals[0].resources.length,2);assert.equal(m.electrical?.requirements[0].outlets,2);
 assert.equal(m.electrical?.powerAnswer,"available");assert.equal(m.electrical?.generatorStatus,"not_requested");
 assert.equal(m.collection.length,2);
 assert.doesNotMatch(JSON.stringify(m),/privateTax|total_cents|999999/);
});
test("legacy nonpowered and unknown profiles preserve distinct review behavior",async()=>{
 const furniture=await fixture({name:"Chair",outlets:null,profile:"nonpowered"}).load(business,job);
 const unknown=await fixture({name:"Mystery",outlets:null,profile:"unknown"}).load(business,job);
 assert.equal(furniture?.status,"ready");assert.equal(unknown?.status,"ready");
 if(furniture?.status==="ready")assert.equal(furniture.electrical,null);
 if(unknown?.status==="ready"){assert.equal(unknown.electrical?.officeReview,true);assert.equal(unknown.electrical?.requirements[0].outlets,null);}
});
test("generator inclusion retains unverified coverage and pickup names",async()=>{
 const m=await fixture({name:"Castle",outlets:2,profile:"powered",generator:true}).load(business,job);
 assert.equal(m?.status,"ready");if(m?.status!=="ready")return;
 assert.equal(m.electrical?.generatorStatus,"unverified");
 assert.equal(m.electrical?.generators[0].name,"Generator 5000");
 assert.ok(m.collection.some(r=>r.name==="Generator 5000"&&r.quantity===1));
});
test("only an approved sufficient snapshot displays approved generator coverage",async()=>{
 const snapshot=electricalSnapshot([{id:"listing",name:"Castle",profile:{state:"powered",devices:[
  {kind:"blower",count:1,voltage:120,amps:10,runningWatts:1000,startingWatts:1500,startingAmps:13}
 ]}}],[{inventoryItemId:"listing",quantity:1}],true,"generator_request");
 const approved={...snapshot,assessment:"sufficient" as const,approval:{approved:true},officeReview:false};
 const m=await fixture({name:"Castle",outlets:2,profile:"powered",generator:true,snapshot:approved}).load(business,job);
 assert.equal(m?.status,"ready");if(m?.status!=="ready")return;
 assert.equal(m.electrical?.generatorStatus,"approved");
 assert.equal(m.electrical?.requirements[0].deviceCount,1);
 assert.equal(m.electrical?.requirements[0].loadSpecified,true);
 const unverified=await fixture({name:"Castle",outlets:2,profile:"powered",generator:true,
  snapshot:{...approved,officeReview:true}}).load(business,job);
 assert.equal(unverified?.status,"ready");if(unverified?.status==="ready")assert.equal(unverified.electrical?.generatorStatus,"unverified");
});
test("manifest reads remain scoped to the requested tenant and job",async()=>{
 const f=fixture({name:"Castle",outlets:2,profile:"powered"});
 assert.equal(await f.load(other,job),null);assert.equal(await f.load(business,other),null);
});
test("older responses and unavailable manifests remain valid; financial fields are rejected",()=>{
 const data={workspace:{id:business,displayName:"Tenant",membershipRole:"staff",technicianEligible:true,availableCapabilities:[]},
  job:{id:job,businessId:business,jobNumber:137,title:"Job",description:null,status:"confirmed",priority:"normal",
   startsAt:null,endsAt:null,arrivalWindowStart:null,arrivalWindowEnd:null,customer:null,service:null,serviceAddress:null},
  assignment:{role:"primary",allowedActions:["add_note"]},payment:{state:"financial_state_unavailable",collectionAuthorized:false,
   authorizedAmountCents:0,permittedMethods:[],partialPaymentsAllowed:false,minimumPartialPaymentCents:0},
  permittedStatusTransitions:[],notes:[]};
 assert.equal(jobDetailDataSchema.safeParse(data).success,true);
 assert.equal(jobDetailDataSchema.safeParse({...data,rentalManifest:{status:"unavailable"}}).success,true);
 assert.equal(jobDetailDataSchema.safeParse({...data,rentalManifest:{status:"unavailable",total_cents:100}}).success,false);
});
test("mobile route authorizes workspace and assignment before loading privileged manifest",async()=>{
 const f=fixture({name:"Castle",outlets:2,profile:"powered"});
 const makeQuery=(table:string)=>{
  let tenant="",jobId="";
  const q={select:()=>q,eq:(k:string,v:string)=>{if(k==="business_id")tenant=v;if(k==="job_id"||k==="id")jobId=v;return q;},
   order:()=>q,limit:()=>q,maybeSingle:async()=>({data:table==="job_assignments"&&tenant===business&&jobId===job?{assignment_role:"primary"}:
    table==="jobs"&&tenant===business&&jobId===job?{id:job,business_id:business,job_number:137,title:"Job",status:"confirmed",priority:"normal",description:null,starts_at:null,ends_at:null,arrival_window_start:null,arrival_window_end:null,service_address:null}:null,error:null}),
   then:(resolve:(v:unknown)=>void)=>resolve({data:[],error:null})};
  return q;
 };
 const context={user:{id:"user"},workspaces:[{id:business,displayName:"Tenant",membershipRole:"staff",technicianEligible:true,availableCapabilities:[]}],
  techniciansByBusinessId:new Map([[business,{id:"tech"}]]),supabase:{from:makeQuery,rpc:async()=>({data:null})}};
 const route=moduleWith<typeof import("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts")>(
  "app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",{
   "@/lib/jobs/workflowPolicy":workflowPolicy,
   "@/lib/mobileJobResponseOptions":jobResponseOptions,
   "@/lib/financial/completionCollectionAvailability":{completionCollectionAvailable:async()=>false},
   "@/lib/mobileApi":{...auth,createMobileAuthorizationContext:async()=>context,newMobileRequestId:()=>"request"},
   "@/lib/mobileRentalSetupInstructions":setupInstructions,"@/lib/mobileRentalManifest":{loadMobileRentalManifest:f.load},"@servonas/shared":{jobDetailDataSchema,employeeOperationalPaymentState},
   "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>null},"@/lib/electricalOperations":operations,
   "@/lib/jobStatusTransitions":{availableJobTransitions:()=>[]},
   "@/lib/mobileApiResponse":{mobileSuccess:(data:unknown)=>Response.json({data}),
    mobileError:(e:auth.MobileApiError)=>Response.json({error:e.code},{status:e.status}),
    handleMobileApiError:(e:unknown)=>{if(!(e instanceof auth.MobileApiError))throw e;return Response.json({error:e.code},{status:e.status});}}
  });
 const call=(b:string,j:string,query="?manifest=1")=>route.GET(new Request("https://example.test/"+query),{params:Promise.resolve({businessId:b,jobId:j})});
 assert.equal((await call(other,job)).status,403);
 assert.equal((await call(business,other)).status,404);assert.equal(f.calls.length,0);
 const ok=await call(business,job);assert.equal(ok.status,200);assert.equal(f.calls.length,1);
 const old=await call(business,job,"?electrical=1");assert.equal(old.status,200);
 assert.equal("rentalManifest" in (await old.json()).data,false);
 assert.equal(f.calls.length,1);
});
test("native screen retains actions and renders a safe unavailable state",()=>{
 const screen=readFileSync("apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx","utf8");
 const component=readFileSync("apps/mobile/components/rental-manifest.tsx","utf8");
 assert.match(screen,/!data\.rentalManifest&&data\.electrical/);
 assert.match(screen,/Message customer/);assert.match(screen,/addJobNote/);assert.match(screen,/transitionJobStatus/);
 assert.match(screen,/data\.payment\.collectionAuthorized/);assert.match(component,/Confirm requirements with dispatch/);
});
