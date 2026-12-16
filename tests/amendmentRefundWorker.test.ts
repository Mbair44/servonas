import test from "node:test";
import assert from "node:assert/strict";
import {processAmendmentRefundIntent} from "../lib/financial/amendmentRefundWorker";

test("amendment refunds require review and never contact the provider",async()=>{
 const deps={db:{rpc:()=>{throw Error("Unexpected claim");}},providerFactory:()=>{throw Error("Unexpected provider");}};
 const result=await processAmendmentRefundIntent(deps as any,{businessId:"business",intentId:"intent"});
 assert.equal(result.status,"manual_review");
});
