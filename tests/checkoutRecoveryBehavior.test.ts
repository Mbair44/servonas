import assert from "node:assert/strict";
import {test} from "node:test";
import {reconcileCheckoutAttempt} from "../lib/checkoutRecovery.ts";

const response=(body:unknown,ok=true)=>({ok,json:async()=>body}) as Response;

test("delayed status response resumes the existing Stripe checkout",async()=>{
  let called=0;
  const result=await reconcileCheckoutAttempt(async(_path,init)=>{called++;assert.equal(init?.method,"POST");await new Promise(resolve=>setTimeout(resolve,5));return response({status:"checkout_ready",resumeUrl:"https://checkout.stripe.test/session"});},"/status","attempt","identity");
  assert.deepEqual(result,{kind:"resume",url:"https://checkout.stripe.test/session"});
  assert.equal(called,1);
});

test("unknown status never authorizes a new submission",async()=>{
  const result=await reconcileCheckoutAttempt(async()=>response({status:"unknown"},false),"/status","attempt","identity");
  assert.deepEqual(result,{kind:"unknown",message:"The checkout attempt could not be verified."});
});

test("completed and pending states remain distinct",async()=>{
  assert.deepEqual(await reconcileCheckoutAttempt(async()=>response({status:"finalized"}),"/status","attempt","identity"),{kind:"completed",status:"finalized"});
  assert.deepEqual(await reconcileCheckoutAttempt(async()=>response({status:"submitted"}),"/status","attempt","identity"),{kind:"pending",status:"submitted"});
});
