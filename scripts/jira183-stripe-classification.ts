import Stripe from "stripe";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {reconcileAutomaticFailure} from "../lib/financial/reconcileAutomaticFailure";
import {verifyAutomaticFailure} from "../lib/financial/automaticPaymentOutcome";

const key=process.env.JIRA183_STRIPE_TEST_SECRET_KEY??"",account=process.env.JIRA183_STRIPE_TEST_ACCOUNT_ID??"";
if(!/^sk_test_[A-Za-z0-9]+$/.test(key)||!/^acct_[A-Za-z0-9]+$/.test(account))throw Error("Test configuration required");
const stripe=new Stripe(key),business="00000000-0000-0000-0000-000000000001";
async function main(){
 assert.equal((await stripe.balance.retrieve({},{stripeAccount:account})).livemode,false);
 for(const test of [
  {method:"pm_card_chargeDeclinedExpiredCard",kind:"decline",reason:"expired_card"},
  {method:"pm_card_visa_chargeDeclined",kind:"decline",reason:"declined"},
  {method:"pm_card_authenticationRequired",kind:"authentication",reason:null},
 ]){
  const payment=randomUUID();
  let intent:Stripe.PaymentIntent|undefined;
  try{
   intent=await stripe.paymentIntents.create({amount:9250,currency:"usd",payment_method_types:["card"],
    payment_method:test.method,confirm:true,off_session:true,
    metadata:{business_id:business,payment_id:payment,servonas_kind:"rental_completion_autopay"}},
    {stripeAccount:account});
  }catch(error){
   if(!(error instanceof Stripe.errors.StripeCardError))throw error;
   intent=error.payment_intent;
  }
  assert.ok(intent&&intent.livemode===false);
  const input={stripe,accountId:account,businessId:business,paymentId:payment,intentId:intent.id,amountCents:9250,currency:"USD"};
  const result=await verifyAutomaticFailure(input);
  assert.equal(result.classification.kind,test.kind);
  if(result.classification.kind==="decline")assert.equal(result.classification.reason,test.reason);
  if(test.kind==="authentication"){
   assert.equal(result.retired,false);
   let calls=0;
   assert.equal(await reconcileAutomaticFailure({async rpc(){calls++;throw Error("Unexpected lock release");}},
    {...input,occurredAt:null}),false);
   assert.equal(calls,0);
   // Cleanup of the isolated test intent after verifying that reconciliation kept its protection.
   await stripe.paymentIntents.cancel(intent.id,{},{stripeAccount:account,idempotencyKey:"jira183-cleanup:"+payment});
  }else assert.equal(result.retired,true);
 }
 console.log("PASS: expired, generic decline and authentication-required sandbox classification");
}
main().catch(()=>{console.error("Sandbox classification failed");process.exitCode=1;});
