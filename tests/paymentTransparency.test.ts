import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {paymentExample,feeCapProgress,chargeTransparency,directChargeFeePayer} from "../lib/pricing/paymentTransparency";
import {loadTransactionEvidence,loadFeeCycle,type PaymentReference} from "../lib/pricing/paymentTransparencyServer";
import {canManageFinancials} from "../lib/access";
import {renderToStaticMarkup} from "react-dom/server";
import {createElement} from "react";
import {PaymentFeeDisclosure} from "../components/PaymentFeeDisclosure";

const cast=<T,>(x:unknown)=>x as T;
test("disclosure separates optional payments, subscription and processing fees",()=>{
 const html=renderToStaticMarkup(createElement(PaymentFeeDisclosure));
 for(const text of ["3%","$99","Cash and check","subscriptions are separate","hypothetical","not a Stripe rate"])assert.ok(html.includes(text),text);
});
test("examples honor partial and exhausted caps without assuming a Stripe rate",()=>{
 assert.deepEqual(paymentExample(10000,300,9900),{gross:10000,processing:300,platform:300,net:9400});
 assert.equal(paymentExample(10000,300,100).net,9600);
 assert.equal(paymentExample(10000,300,0).net,9700);
 assert.throws(()=>paymentExample(100,100,9900));
 // Separate payments on the same booking each consume the remaining cap.
 let remaining=400;
 for(const expected of [300,100,0]){const fee=paymentExample(10000,300,remaining).platform;assert.equal(fee,expected);remaining-=fee;}
});
test("cycle progress distinguishes reservations, resets and does not restore cap on refunds",()=>{
 assert.deepEqual(feeCapProgress(9800,50),{captured:9800,reserved:50,cap:9900,remaining:50,reached:false});
 assert.equal(feeCapProgress(9900,0).reached,true);
 assert.equal(feeCapProgress(0,0).remaining,9900);
 assert.throws(()=>feeCapProgress(-1,0));
});
const charge=()=>cast<Stripe.Charge>({id:"ch_a",amount:10000,currency:"usd",status:"succeeded",amount_refunded:2000,
 application_fee_amount:300,application_fee:{amount:300,amount_refunded:60,currency:"usd"},
 balance_transaction:{net:9400,currency:"usd",status:"available",fee_details:[{type:"stripe_fee",amount:300},{type:"application_fee",amount:300}]},
 metadata:{business_id:"a"}});
test("actual fee evidence preserves refunds and missing data without inventing fees",()=>{
 const d=chargeTransparency(charge());
 assert.equal(d.processing,300);assert.equal(d.platform,300);assert.equal(d.platformRefunded,60);assert.equal(d.refunded,2000);assert.equal(d.balanceNet,9400);
 const missing=chargeTransparency(cast<Stripe.Charge>({amount:100,currency:"usd",amount_refunded:0,application_fee_amount:20}));
 assert.equal(missing.processing,null);assert.equal(missing.platform,null);assert.equal(missing.balanceNet,null);
});
const payment=cast<PaymentReference>({id:"p",provider:"stripe",provider_account_id:"acct_a",provider_charge_id:"ch_a",amount_cents:10000,currency:"USD"});
test("tenant mismatch and offline payments never request Stripe",async()=>{
 let calls=0;
 const stripe=cast<Pick<Stripe,"charges"|"accounts">>({accounts:{retrieve:async()=>({id:"acct_a",metadata:{business_id:"a"},controller:{fees:{payer:"application_express"}}})},charges:{retrieve:async()=>{calls++;return charge()}}});
 assert.equal((await loadTransactionEvidence(payment,"a","acct_b",stripe)).kind,"unavailable");
 assert.equal((await loadTransactionEvidence({...payment,provider:"offline"},"a","acct_a",stripe)).kind,"offline");
 assert.equal(calls,0);
 assert.equal((await loadTransactionEvidence(payment,"a","acct_a",stripe)).kind,"stripe");
 assert.equal((await loadTransactionEvidence(payment,"b","acct_a",stripe)).kind,"unavailable");
 assert.equal(canManageFinancials("staff"),false);assert.equal(canManageFinancials("owner"),true);assert.equal(canManageFinancials("admin"),true);
});
test("billing cycle uses canonical bounds and does not reuse a prior cycle",async()=>{
 let start="";
 const db=cast<SupabaseClient>({rpc:async()=>({data:[{cycle_starts_at:"2026-02-01T00:00:00Z",cycle_ends_at:"2026-03-01T00:00:00Z"}]}),
  from:(table:string)=>table==="business_pricing_profiles"?{select(){return this},eq(){return this},maybeSingle:async()=>({data:{billing_anchor_at:"2026-01-01T00:00:00Z",rollout_enabled:true,plan_key:"starter"}})}:
   {select(){return this},eq(key:string,value:string){if(key==="cycle_starts_at")start=value;return this},maybeSingle:async()=>({data:null})}});
 const cycle=await loadFeeCycle(db,"a");
 assert.equal(start,"2026-02-01T00:00:00Z");assert.equal(cycle?.captured,0);assert.equal(cycle?.remaining,9900);
});

test("fee payer is derived from Stripe controller, never guessed",()=>{
 const account=(payer:string)=>cast<Stripe.Account>({controller:{fees:{payer}}});
 assert.equal(directChargeFeePayer(account("application_express")),"connected account");
 assert.equal(directChargeFeePayer(account("account")),"connected account");
 assert.equal(directChargeFeePayer(account("application")),"Servonas platform");
 assert.equal(directChargeFeePayer(cast<Stripe.Account>({})),null);
});
test("recorded adjustments are scoped to the tenant and reservation",async()=>{
 const {loadPlatformAdjustments}=await import("../lib/pricing/paymentTransparencyServer");
 const filters:string[]=[];
 const db=cast<SupabaseClient>({from:(table:string)=>({
  select(){return this},eq(key:string,value:string){filters.push(key+"="+value);return this},in(){return this},
  maybeSingle:async()=>({data:{id:"r"}}),
  order:async()=>({data:[{event_type:"refund_reversal",amount_cents:-60,occurred_at:"2026-01-01"}]})
 })});
 const result=await loadPlatformAdjustments(db,"a","ch_a");
 assert.equal(result?.[0].amount_cents,-60);
 assert.deepEqual(filters,["business_id=a","provider_charge_id=ch_a","business_id=a","reservation_id=r"]);
});
