import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("amendment commit route is gated and calls the unpaid reconciliation RPC",()=>{
 const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/commit/route.ts",import.meta.url),"utf8");
 assert.match(source,/TICKET39_AMENDMENT_COMMIT_ENABLED/);assert.doesNotMatch(source,/NEXT_PUBLIC_APP_ENV===\"production\"/);assert.match(source,/TICKET39_REFUND_DISPATCH_ENABLED/);assert.match(source,/TICKET39_REFUND_EXECUTION_ENABLED/);assert.match(source,/commit_ticket39_unpaid_setup_amendment/);assert.doesNotMatch(source,/p_new_total_cents/);
});

test("disabled financial gates block commits and refunds in production",async()=>{
 const ts=(await import("typescript")).default;
 const {runInNewContext}=await import("node:vm");
 const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/commit/route.ts",import.meta.url),"utf8");
 const calls:string[]=[];
 const db={rpc:async(name:string)=>{calls.push(name);return {data:{refund_intent_id:"intent"},error:null};}};
 const modules:Record<string,unknown>={
  "next/server":{NextResponse:{json:(value:unknown,init?:ResponseInit)=>Response.json(value,init)}},
  "@/lib/access":{canManageBusiness:()=>true},
  "@/lib/workspace":{requireWorkspace:async()=>({business:{id:"tenant"},role:"owner"})},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/financial/amendmentRefundWorker":{processAmendmentRefundIntent:async()=>{calls.push("refund");}},
  "@/lib/financial/stripeAmendmentRefundProvider":{stripeAmendmentRefundProvider:()=>({})},
 };
 const run=async(env:Record<string,string>)=>{
  const exports:Record<string,any>={};
  runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:(name:string)=>modules[name],process:{env}});
  return exports.POST(new Request("https://example.test/commit",{method:"POST",body:JSON.stringify({amendmentId:"a",revisionId:"r",bookingId:"b"})}),{params:Promise.resolve({businessSlug:"tenant"})}) as Promise<Response>;
 };
 assert.equal((await run({NEXT_PUBLIC_APP_ENV:"production",TICKET39_AMENDMENT_COMMIT_ENABLED:"false"})).status,409);
 assert.deepEqual(calls,[]);
 assert.equal((await run({NEXT_PUBLIC_APP_ENV:"production",TICKET39_AMENDMENT_COMMIT_ENABLED:"true",TICKET39_REFUND_DISPATCH_ENABLED:"true",TICKET39_REFUND_EXECUTION_ENABLED:"false"})).status,200);
 assert.deepEqual(calls,["commit_ticket39_unpaid_setup_amendment"]);
});
