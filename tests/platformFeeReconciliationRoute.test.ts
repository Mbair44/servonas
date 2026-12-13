import assert from "node:assert/strict";
import test from "node:test";
import {reconcileScheduledWork} from "../lib/platformFeeReconciliationRun.ts";

const db={} as any, stripe={} as any;

test("cron returns platform-fee results when mixed recovery fails",async()=>{
 let feesCalled=false;
 const result=await reconcileScheduledWork({db,stripe,
  reconcileFees:async()=>{feesCalled=true;return {fees:1};},
  reconcileMixed:async()=>{throw Error("provider unavailable");},
 });
 assert.equal(feesCalled,true);
 assert.deepEqual(result,{fees:1,mixedCheckout:{error:"Mixed checkout recovery was unavailable."},amendmentRefunds:{disabled:true}});
});

test("cron starts mixed recovery even when platform-fee processing fails",async()=>{
 let mixedCalled=false;
 await assert.rejects(()=>reconcileScheduledWork({db,stripe,
  reconcileFees:async()=>{throw Error("fee failure");},
  reconcileMixed:async()=>{mixedCalled=true;return {reviewed:1};},
 }));
 assert.equal(mixedCalled,true);
});
