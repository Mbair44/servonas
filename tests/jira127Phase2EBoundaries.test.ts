import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {createRequire} from "node:module";
import ts from "typescript";
import {canManageBusiness} from "../lib/access";
import {isAuthorizedCronRequest} from "../lib/cronAuth";
import {setupAmendmentCommitEnabled} from "../lib/bookingManage/setupAmendmentExecutionGates";

const requireLocal=createRequire(import.meta.url);
function load(path:string,modules:Record<string,unknown>){
 const source=readFileSync(path,"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports:Record<string,any>={};
 runInNewContext(code,{exports,require:(name:string)=>{
  if(Object.hasOwn(modules,name))return modules[name];
  if(name.startsWith("node:"))return requireLocal(name);
  if(name.startsWith("@/lib/"))return new Proxy({}, {get:()=>()=>{throw Error("Unexpected call to "+name);}});
  throw Error("Unexpected dependency "+name);
 },Request,Response,URL,Date,console,process,Number,String,Boolean,Math,JSON,RegExp});
 return exports;
}
const server={"NextResponse":{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}};
for(const endpoint of ["accept","commit","package-commit","package-editor","package-proposal","package-removal-commit","package-removal-proposal","setup-proposal"]){
 test("ordinary financial grant cannot access specialized amendment "+endpoint,async()=>{
  for(const role of ["manager","technician","staff"]){
   let privileged=false;
   const route=load("app/api/workspace/[businessSlug]/amendments/"+endpoint+"/route.ts",{
    "next/server":server,"@/lib/access":{canManageBusiness},
    "@/lib/workspace":{requireWorkspace:async()=>({business:{id:"tenant"},role,user:{id:"user"}})},
    "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>{privileged=true;throw Error("Privileged access");}},
    "@/lib/bookingManage/setupAmendmentExecutionGates":{setupAmendmentCommitEnabled},
   });
   // Some routes import additional preview helpers. Their invocation is forbidden on denial.
   const handler=route.POST??route.GET;
   const response=await handler(new Request("https://example.test/amendment",{method:route.POST?"POST":"GET"}),{params:Promise.resolve({businessSlug:"tenant"})});
   assert.equal(response.status,403,role+" "+endpoint);
   assert.equal(privileged,false);
  }
 });
}

test("financial administration rejects a granted manager before downstream effects",async()=>{
 class Redirect extends Error{}
 const navigation={redirect:()=>{throw new Redirect();},notFound:()=>{throw new Error("not found");}};
 const db={auth:{getUser:async()=>({data:{user:{id:"user"}}})},
  from:(name:string)=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:name==="businesses"?{id:"tenant",owner_user_id:"other"}:{role:"manager"},error:null})};return q;},
  rpc:async()=>({data:{ordinary:true,permission_admin:false},error:null})};
 const workspace=load("lib/workspace.ts",{"next/navigation":navigation,"react":{cache:(fn:unknown)=>fn},
  "./supabaseAdmin":{getSupabaseAdmin:()=>{throw Error("Unexpected privileged access");}},
  "./supabaseServer":{createSupabaseServerClient:async()=>db},
  "./platformAccess":{isServonasPlatformAdmin:async()=>false},
  "./entitlements/service":{getEntitlementSummary:async()=>({}),assertCanAccess:async()=>{}},
  "./entitlements/evaluate":{},"./entitlements/errors":{EntitlementAccessError:class extends Error{}},
 });
 assert.equal((await workspace.requireFinancialWorkspace("tenant")).role,"financial_manager");
 await assert.rejects(()=>workspace.requireFinancialAdministrationCapability("tenant","invoices"),Redirect);
});

test("renewed collection cron requires its secret and explicit tenant rollout",async()=>{
 const calls:string[]=[];
 const route=load("app/api/cron/booking-authorized-collection/route.ts",{
  "next/server":server,"@/lib/cronAuth":{isAuthorizedCronRequest},
  "@/lib/releaseDrain":{withReleaseDrain:async(_request:Request,_worker:string,run:()=>Promise<Response>)=>run()},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>{calls.push("client");return {
   from:()=>{throw Error("No scan when disabled");}
  };}},
  "@/lib/financial/recurringBilling":{processCompletedJobBilling:()=>{throw Error("Unexpected billing");}},
 });
 const saved=process.env.CRON_SECRET,enabled=process.env.JIRA136_REAUTH_ENABLED;
 try{
  process.env.CRON_SECRET="synthetic";process.env.JIRA136_REAUTH_ENABLED="false";
  assert.equal((await route.GET(new Request("https://example.test"))).status,401);
  assert.deepEqual(calls,[]);
  const result=await route.GET(new Request("https://example.test",{headers:{authorization:"Bearer synthetic"}}));
  assert.deepEqual(await result.json(),{processed:0});
 }finally{
  if(saved===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=saved;
  if(enabled===undefined)delete process.env.JIRA136_REAUTH_ENABLED;else process.env.JIRA136_REAUTH_ENABLED=enabled;
 }
});

test("completion billing respects renewed consent timing and idempotent claims",async()=>{
 let claim="claimed",enabled=true; const version="jira136_reauth_v1",scheduled="2099-01-01T00:00:00Z";
 const calls:string[]=[];
 const db={
  rpc:async(name:string)=>{calls.push(name);if(name==="claim_p0_completion_billing")return {data:claim,error:null};
   if(name==="finish_p0_completion_billing")return {error:null};throw Error("Unexpected billing operation "+name);},
  from:(table:string)=>{
   calls.push(table);
   const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==="bookings"?
    {id:"booking",business_id:"tenant",final_payment_authorization_version:version,balance_charge_scheduled_for:scheduled,balance_due_cents:12500}:
    {outcome:"paid"},error:null})};return q;
  },
 };
 const unused=new Proxy({}, {get:()=>()=>{throw Error("Unexpected provider or billing effect");}});
 const modules:Record<string,unknown>={
  "./reconcileAutomaticFailure":unused,
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/rentalBookingPresentation":{isMixedBookingSnapshot:()=>false,loadRentalBundlePresentation:async()=>null},
  "@/lib/bookingManage/paymentAuthorizationPolicy":{authorizationEnabled:()=>enabled},
 };
 // Supply inert dependencies for branches that must remain unreachable.
 const source=readFileSync("lib/financial/recurringBilling.ts","utf8");
 for(const match of source.matchAll(/from "(@\/lib\/[^"]+)"/g))modules[match[1]]??=unused;
 const billing=load("lib/financial/recurringBilling.ts",modules);
 let result=await billing.processCompletedJobBilling("job",{completionCollection:"charge"});
 assert.equal(result.action,"scheduled");
 assert.deepEqual(calls,["claim_p0_completion_billing","bookings","finish_p0_completion_billing"]);
 calls.length=0;enabled=false;
 result=await billing.processCompletedJobBilling("job");
 assert.equal(result.action,"unauthorized");assert.equal(result.error,"renewed_collection_disabled");
 calls.length=0;claim="finished";
 result=await billing.processCompletedJobBilling("job");
 assert.equal(result.action,"paid");assert.deepEqual(calls,["claim_p0_completion_billing","p0_completion_billing_receipts"]);
 calls.length=0;claim="busy";
 result=await billing.processCompletedJobBilling("job");
 assert.equal(result.error,"completion_billing_requires_review");assert.deepEqual(calls,["claim_p0_completion_billing"]);
});

test("authorized collection cron delegates only eligible tenant jobs to canonical billing",async()=>{
 const calls:unknown[]=[];
 const q:any={select:()=>q,eq:(key:string,value:unknown)=>{calls.push([key,value]);return q;},
  lte:()=>q,gt:()=>q,limit:async()=>({data:[{bookings:{job_id:"job"}}],error:null})};
 const route=load("app/api/cron/booking-authorized-collection/route.ts",{
  "next/server":server,"@/lib/cronAuth":{isAuthorizedCronRequest},
  "@/lib/releaseDrain":{withReleaseDrain:async(_request:Request,_worker:string,run:()=>Promise<Response>)=>run()},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>({from:(table:string)=>{assert.equal(table,"booking_payment_authorizations");return q;}})},
  "@/lib/financial/recurringBilling":{processCompletedJobBilling:async(...args:unknown[])=>{calls.push(args);return {action:"paid"};}},
 });
 const keys=["CRON_SECRET","JIRA136_REAUTH_ENABLED","JIRA136_REAUTH_BUSINESS_ID"] as const;
 const saved=keys.map(k=>process.env[k]);
 try{
  process.env.CRON_SECRET="synthetic";process.env.JIRA136_REAUTH_ENABLED="true";process.env.JIRA136_REAUTH_BUSINESS_ID="tenant";
  const result=await route.GET(new Request("https://example.test",{headers:{authorization:"Bearer synthetic"}}));
  assert.deepEqual(await result.json(),{processed:1,review:0});
  assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(["business_id","tenant"])));
  assert.ok(calls.some(c=>JSON.stringify(c)===JSON.stringify(["job",{force:true,completionCollection:"charge"}])));
 }finally{keys.forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];});}
});
