import test from "node:test";
import assert from "node:assert/strict";
import {canUseFinancialControls} from "../lib/financial/actionAuthorization";
import {readMobileFinancialDashboard} from "../lib/mobileFinancialAccess";
import {MobileApiError} from "../lib/mobileApi";

const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002";
const dashboard={schemaVersion:1,available:true,timezone:"UTC",asOfDate:"2026-12-01",currency:"USD",
 collectedTodayCents:1200,collectedMonthCents:2400,outstandingCents:3500,bookedMonthCents:5900,
 confirmedMonthCount:2,upcoming30DayCents:3500};
function fixture(){
 const calls:{name:string;business:unknown}[]=[];
 const grants=new Set<string>();
 const db={async rpc(name:string,args:{p_business_id:string}){
  calls.push({name,business:args.p_business_id});
  if(name==="financial_authorization")return {data:{ordinary:grants.has(args.p_business_id),refund:false,stripe:false,subscription:false,permission_admin:false},error:null};
  if(name==="mobile_dashboard_financials")return grants.has(args.p_business_id)?{data:dashboard,error:null}:{data:null,error:{code:"42501"}};
  throw new Error("Unexpected RPC");
 }};
 const context=()=>({supabase:db,workspaces:[a,b].map(id=>({id,membershipRole:"manager",
  availableCapabilities:grants.has(id)?["financial_dashboard"]:[]}))}) as unknown as Parameters<typeof readMobileFinancialDashboard>[0];
 return {calls,grants,db:db as unknown as Parameters<typeof canUseFinancialControls>[0],context};
}
test("financial controls resolve live tenant permission and deny after revocation",async()=>{
 const f=fixture();
 assert.equal(await canUseFinancialControls(f.db,a,"manager"),false);
 f.grants.add(a);
 assert.equal(await canUseFinancialControls(f.db,a,"manager"),true);
 assert.equal(await canUseFinancialControls(f.db,b,"manager"),false);
 f.grants.delete(a);
 assert.equal(await canUseFinancialControls(f.db,a,"manager"),false);
 assert.ok(f.calls.every(c=>c.name==="financial_authorization"));
});
test("native financial endpoint denies before the data RPC and rechecks backend revocation",async()=>{
 const f=fixture();
 await assert.rejects(()=>readMobileFinancialDashboard(f.context(),a),(e:unknown)=>e instanceof MobileApiError&&e.status===403);
 assert.equal(f.calls.length,0);
 f.grants.add(a);
 const active=f.context();
 assert.deepEqual(await readMobileFinancialDashboard(active,a),dashboard);
 await assert.rejects(()=>readMobileFinancialDashboard(f.context(),b),(e:unknown)=>e instanceof MobileApiError&&e.status===403);
 f.grants.delete(a);
 await assert.rejects(()=>readMobileFinancialDashboard(active,a),(e:unknown)=>e instanceof MobileApiError&&e.status===403);
 assert.deepEqual(f.calls.map(c=>c.name),["mobile_dashboard_financials","mobile_dashboard_financials"]);
});
test("authorization errors and malformed dashboards fail closed",async()=>{
 const f=fixture();
 const broken={rpc:async()=>({data:{ordinary:true},error:{code:"XX000"}})} as unknown as typeof f.db;
 assert.equal(await canUseFinancialControls(broken,a,"owner"),false);
 f.grants.add(a);
 const context=f.context();
 context.supabase={rpc:async()=>({data:{...dashboard,unexpectedFinancialField:123},error:null})} as unknown as typeof context.supabase;
 await assert.rejects(()=>readMobileFinancialDashboard(context,a),(e:unknown)=>e instanceof MobileApiError&&e.status===503);
});

test("completion payment controls reject ungranted managers before any job or billing read",async()=>{
 const {changeJobStatusWorkflow,JobStatusWorkflowError}=await import("../lib/jobs/changeJobStatus");
 const f=fixture();
 await assert.rejects(()=>changeJobStatusWorkflow({supabase:f.db,businessId:a,actorUserId:"user",actorRole:"manager",
  jobId:"job",status:"completed",collectPayment:true}),JobStatusWorkflowError);
 assert.deepEqual(f.calls.map(c=>c.name),["financial_authorization"]);
});

test("a granted manager passes the completion control gate but cannot carry it to another tenant",async()=>{
 const {changeJobStatusWorkflow,JobStatusWorkflowError}=await import("../lib/jobs/changeJobStatus");
 const f=fixture();f.grants.add(a);
 const db={...f.db,from(){throw new Error("job read reached");}} as unknown as typeof f.db;
 await assert.rejects(()=>changeJobStatusWorkflow({supabase:db,businessId:a,actorUserId:"user",actorRole:"manager",
  jobId:"job",status:"completed",collectPayment:true}),/job read reached/);
 await assert.rejects(()=>changeJobStatusWorkflow({supabase:db,businessId:b,actorUserId:"user",actorRole:"manager",
  jobId:"job",status:"completed",collectPayment:true}),JobStatusWorkflowError);
});

test("native workspace switching and refresh never carry financial grants between businesses",async()=>{
 const {projectMobileWorkspaces,resolveMobileFinancialCapabilities}=await import("../lib/mobileApi");
 const f=fixture();f.grants.add(a);
 const memberships=[a,b].map(id=>({business_id:id,user_id:"user",role:"manager",businesses:{id,name:id}}));
 const {workspaces}=projectMobileWorkspaces(memberships,[],[],"user");
 await resolveMobileFinancialCapabilities(f.db,workspaces);
 assert.equal(workspaces[0].availableCapabilities.includes("financial_dashboard"),true);
 assert.equal(workspaces[1].availableCapabilities.includes("financial_dashboard"),false);
 f.grants.delete(a);f.grants.add(b);
 await resolveMobileFinancialCapabilities(f.db,workspaces);
 assert.equal(workspaces[0].availableCapabilities.includes("financial_dashboard"),false);
 assert.equal(workspaces[1].availableCapabilities.includes("financial_dashboard"),true);
});
