import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {succeededChargeRefunds} from "../lib/pricing/chargeRefunds.ts";

test("fetches succeeded refunds from the owning account across pages",async()=>{
 const stripe={refunds:{list:(params:unknown,options:unknown)=>{
  assert.deepEqual(params,{charge:"ch_test",limit:100});
  assert.deepEqual(options,{stripeAccount:"acct_test"});
  return (async function*(){yield {id:"re_1",status:"succeeded"};yield {id:"re_2",status:"pending"};yield {id:"re_3",status:"succeeded"};})();
 }}} as unknown as Pick<Stripe,"refunds">;
 assert.deepEqual((await succeededChargeRefunds(stripe,"ch_test","acct_test")).map(r=>r.id),["re_1","re_3"]);
});

test("propagates provider failures for webhook retry",async()=>{
 const stripe={refunds:{list:()=> (async function*(){throw Error("provider unavailable");})()}} as unknown as Pick<Stripe,"refunds">;
 await assert.rejects(succeededChargeRefunds(stripe,"ch_test","acct_test"),/provider unavailable/);
});
