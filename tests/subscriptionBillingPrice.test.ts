import {test} from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {verifyBillingPrice} from "../lib/pricing/subscriptionReconciliation";
process.env.STRIPE_SERVONAS_BILLING_ACCOUNT_ID="acct_platform";
process.env.STRIPE_SERVONAS_BILLING_MODE="test";
const price={active:true,livemode:false,product:{active:true,livemode:false},currency:"usd",unit_amount:5000,recurring:{interval:"month",interval_count:1}};
const stripe=(account:string,p:unknown)=>({accounts:{retrieve:async()=>({id:account})},prices:{retrieve:async()=>p}}) as unknown as Stripe;
test("billing prices must belong to the configured platform, mode and monthly plan",async()=>{
 await verifyBillingPrice(stripe("acct_platform",price),"price_g","growth");
 for(const [account,p,plan] of [
  ["acct_other",price,"growth"],["acct_platform",{...price,livemode:true},"growth"],
  ["acct_platform",{...price,currency:"eur"},"growth"],["acct_platform",{...price,active:false},"growth"],
  ["acct_platform",{...price,product:{active:false,livemode:false}},"growth"],
  ["acct_platform",{...price,recurring:{interval:"year",interval_count:1}},"growth"],
  ["acct_platform",price,"scale"],
 ] as const)await assert.rejects(verifyBillingPrice(stripe(account,p),"price_g",plan));
});
