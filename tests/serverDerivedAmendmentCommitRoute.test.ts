import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/commit/route.ts",import.meta.url),"utf8");

test("amendment commit route retains commit authorization and leaves refunds for review",()=>{
 assert.match(source,/setupAmendmentCommitEnabled/);
 assert.doesNotMatch(source,/processAmendmentRefundIntent|TICKET39_REFUND_DISPATCH_ENABLED/);
 assert.match(source,/commit_ticket39_unpaid_setup_amendment/);
 assert.match(source,/commit_ticket39_paid_setup_amendment/);
 assert.doesNotMatch(source,/p_new_total_cents/);
});

test("route selects paid or unpaid RPC from tenant booking and fails closed on errors",async()=>{
 const ts=(await import("typescript")).default;
 const {runInNewContext}=await import("node:vm");
 let role="owner",paid=0,lookupError=false,rpcError=false;
 const calls:string[]=[];
 const db={
  from:(table:string)=>{
   assert.equal(table,"bookings");
   const filters:Record<string,string>={};
   const query={select:()=>query,eq:(key:string,value:string)=>{filters[key]=value;return query;},maybeSingle:async()=>{
    assert.equal(filters.business_id,"tenant");
    return lookupError||filters.id!=="booking"?{data:null,error:{code:"42501"}}:{data:{amount_paid_cents:paid},error:null};
   }};
   return query;
  },
  rpc:async(name:string,args:Record<string,string>)=>{
   calls.push(name);
   assert.deepEqual(JSON.parse(JSON.stringify(args)),{p_business_id:"tenant",p_amendment_id:"amendment",p_revision_id:"revision",p_booking_id:"booking"});
   return rpcError?{data:null,error:{code:"40001"}}:{data:{committed:true,refund_intent_id:"intent"},error:null};
  },
 };
 const modules:Record<string,unknown>={
  "next/server":{NextResponse:{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}},
  "@/lib/access":{canManageBusiness:()=>true},
  "@/lib/workspace":{requireWorkspace:async()=>({business:{id:"tenant"},role})},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/financial/amendmentRefundWorker":{processAmendmentRefundIntent:async()=>{calls.push("refund");}},
  "@/lib/financial/stripeAmendmentRefundProvider":{stripeAmendmentRefundProvider:()=>({})},
 };
 const run=async(env:Record<string,string>,bookingId="booking")=>{
  const exports:Record<string,any>={};
  modules["@/lib/bookingManage/setupAmendmentExecutionGates"]={setupAmendmentCommitEnabled:(amount:number)=>env.TICKET39_AMENDMENT_COMMIT_ENABLED==="true"&&(amount>0?env.TICKET39_PAID_AMENDMENT_COMMIT_ENABLED==="true":env.TICKET39_UNPAID_AMENDMENT_COMMIT_ENABLED==="true")};
  runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:(name:string)=>modules[name],process:{env}});
  return exports.POST(new Request("https://example.test/commit",{method:"POST",body:JSON.stringify({amendmentId:"amendment",revisionId:"revision",bookingId})}),{params:Promise.resolve({businessSlug:"tenant"})}) as Promise<Response>;
 };
 const enabled={TICKET39_AMENDMENT_COMMIT_ENABLED:"true",TICKET39_UNPAID_AMENDMENT_COMMIT_ENABLED:"true",TICKET39_PAID_AMENDMENT_COMMIT_ENABLED:"true",TICKET39_REFUND_DISPATCH_ENABLED:"true",TICKET39_REFUND_EXECUTION_ENABLED:"true"};
 assert.equal((await run({TICKET39_AMENDMENT_COMMIT_ENABLED:"false"})).status,409);
 assert.deepEqual(calls,[]);
 role="manager";
 assert.equal((await run(enabled)).status,403);
 role="owner";
 assert.equal((await run(enabled,"foreign-booking")).status,404);
 lookupError=true;
 assert.equal((await run(enabled)).status,404);
 lookupError=false;
 paid=0;
 assert.equal((await run(enabled)).status,200);
 paid=5000;
 assert.equal((await run({...enabled,TICKET39_PAID_AMENDMENT_COMMIT_ENABLED:"false"})).status,409);
 assert.equal((await run(enabled)).status,200);
 assert.deepEqual(calls,["commit_ticket39_unpaid_setup_amendment","commit_ticket39_paid_setup_amendment"]);
 rpcError=true;
 assert.equal((await run(enabled)).status,409);
 assert.equal(calls.some((name:string)=>name==="refund"),false);
});
