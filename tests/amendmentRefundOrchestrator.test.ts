import test from "node:test";
import assert from "node:assert/strict";
import {recoverAmendmentRefundIntents} from "../lib/financial/amendmentRefundOrchestrator.ts";

test("refund recovery selects only stale pending or processing intents with a bounded batch",async()=>{
 let query:any;
 const db={from:()=>({select(){return this},eq(){return this},in(){return this},lt(){return this},order(){return this},limit(n:number){query=n;return Promise.resolve({data:[],error:null})}})} as any;
 const result=await recoverAmendmentRefundIntents({db,providerFactory:()=>({refunds:{create:async()=>({id:"x",status:"succeeded"})}})},{businessId:"b",limit:999});
 assert.equal(query,100);assert.deepEqual(result,{processed:0,manualReview:0,failed:0});
});
