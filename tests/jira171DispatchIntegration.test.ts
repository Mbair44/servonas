import test,{mock} from "node:test";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
test("post-commit scheduler isolates provider failures and leaves recovery available",async t=>{
 const callbacks:(()=>Promise<void>)[]=[];
 let dispatched=0,fail=false;
 mock.module("next/server",{namedExports:{after:(fn:()=>Promise<void>)=>callbacks.push(fn)}});
 mock.module(new URL("../lib/supabaseAdmin.ts",import.meta.url),{namedExports:{getSupabaseAdmin:()=>({})}});
 mock.module(new URL("../lib/bookingPush/worker.ts",import.meta.url),{namedExports:{
  dispatchBookingPushes:async()=>{dispatched++;if(fail)throw Error("mock provider failure");},
 }});
 const log=mock.method(console,"error",()=>{});
 const {scheduleBookingPush}=await import("../lib/bookingPush/schedule");
 const start=performance.now();
 scheduleBookingPush();
 t.diagnostic("Mock scheduler registration: "+(performance.now()-start).toFixed(2)+" ms");
 assert.equal(dispatched,0);
 assert.equal(callbacks.length,1);
 await callbacks.shift()!();assert.equal(dispatched,1);
 fail=true;scheduleBookingPush();
 await callbacks.shift()!();assert.equal(dispatched,2);assert.equal(log.mock.callCount(),1);
 // A failed post-response attempt does not prevent a later recovery attempt.
 fail=false;scheduleBookingPush();await callbacks.shift()!();assert.equal(dispatched,3);
 log.mock.restore();
});
