import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {checkoutSnapshotEligible,verifiedExistingCheckout,readCheckoutSnapshot} from "../lib/bookingManage/existingCheckout";
import {recoverExistingCheckout} from "../lib/bookingManage/recoverExistingCheckout";

const now=Date.parse("2026-12-26T23:00:00Z");
const snapshot=()=>({
 booking:{id:"booking",business_id:"tenant",job_id:"job",status:"completed",
  updated_at:"2026-12-26T20:00:00Z",total_cents:10018,amount_paid_cents:2085,
  refunded_cents:0,balance_due_cents:7933,payment_reconciliation_status:"clear"},
 claim:{id:"claim",session_id:"cs_test_example",amount_cents:7933,created_at:"2026-12-26T21:00:00Z"},
 account:"acct_test",blocked:false,gross:2085,refunded:0
});
const session=()=>({id:"cs_test_example",mode:"payment",status:"open",payment_status:"unpaid",
 expires_at:(now+60000)/1000,amount_total:7933,currency:"usd",payment_intent:null,
 url:"https://checkout.stripe.com/c/pay/example",
 metadata:{business_id:"tenant",booking_id:"booking",payment_kind:"customer_balance"}} as unknown as Stripe.Checkout.Session);
const access={business_id:"tenant",booking_id:"booking"};

test("eligible completed and confirmed bookings reuse only the existing session",()=>{
 for(const status of ["confirmed","paid","completed"]){
  const s=snapshot();s.booking.status=status;
  assert.equal(verifiedExistingCheckout(s,session(),now),session().url);
 }
});
test("expired, paid, processing, wrong account scope, amount or currency are denied",()=>{
 for(const change of [{status:"expired"},{payment_status:"paid"},{payment_intent:{status:"processing"}},
  {payment_intent:{status:"succeeded"}},{expires_at:now/1000},{amount_total:1},{currency:"eur"},
  {id:"other"},{metadata:{business_id:"other",booking_id:"booking",payment_kind:"customer_balance"}}]){
  assert.equal(verifiedExistingCheckout(snapshot(),{...session(),...change} as Stripe.Checkout.Session,now),null);
 }
});
test("changed balance, revision, reconciliation and financial locks fail closed",()=>{
 for(const mutate of [
  (s:ReturnType<typeof snapshot>)=>{s.booking.balance_due_cents=1;},
  (s:ReturnType<typeof snapshot>)=>{s.booking.updated_at="2026-12-26T22:00:00Z";},
  (s:ReturnType<typeof snapshot>)=>{s.blocked=true;},
  (s:ReturnType<typeof snapshot>)=>{s.booking.payment_reconciliation_status="reconciliation_required";},
  (s:ReturnType<typeof snapshot>)=>{s.gross++;},
  (s:ReturnType<typeof snapshot>)=>{s.booking.status="cancelled";}
 ]){
  const s=snapshot();mutate(s);assert.equal(checkoutSnapshotEligible(s),false);
 }
});
test("invalid token and cross-tenant token changes never release a URL",async()=>{
 let reads=0;
 const invalid=await recoverExistingCheckout({resolve:async()=>null,read:async()=>{reads++;return snapshot();},retrieve:async()=>session()});
 assert.equal(invalid.status,404);assert.equal(reads,0);
 let calls=0;
 const changed=await recoverExistingCheckout({resolve:async()=>++calls===1?access:{...access,business_id:"other"},
  read:async()=>snapshot(),retrieve:async()=>session(),now:()=>now});
 assert.equal(changed.status,404);
});
test("changes during Stripe lookup prevent reuse",async()=>{
 let reads=0;
 const result=await recoverExistingCheckout({resolve:async()=>access,read:async()=>{
  const s=snapshot();if(++reads===2)s.claim.session_id="other";return s;
 },retrieve:async()=>session(),now:()=>now});
 assert.equal(result.status,409);
});
test("concurrent clicks return the same session without any creation operation",async()=>{
 const deps={resolve:async()=>access,read:async()=>snapshot(),retrieve:async()=>session(),now:()=>now};
 const results=await Promise.all([recoverExistingCheckout(deps),recoverExistingCheckout(deps)]);
 assert.deepEqual(results,[{status:200,checkoutUrl:session().url},{status:200,checkoutUrl:session().url}]);
});
test("database lock failure stops before querying or retrieving",async()=>{
 const db={rpc:async()=>({error:{message:"locked"}})} as unknown as Parameters<typeof readCheckoutSnapshot>[0];
 assert.equal(await readCheckoutSnapshot(db,"tenant","booking"),null);
});

test("later operational timestamp permits only corroborated committed revision and matching Stripe checkout",()=>{
 const s=snapshot();
 s.booking.updated_at="2026-12-26T22:00:00Z";
 assert.equal(verifiedExistingCheckout(s,session(),now),null);
 const anchored={...s,booking:{...s.booking,subtotal_cents:13214,discount_cents:3964,tax_cents:768,
  assisted_pricing_snapshot:{rentalAmendmentCurrent:{revisionId:"246bb7ec-a8c6-458d-be4c-7fdbb94249f1",
   subtotalCents:13214,discountCents:3964,taxCents:768,totalCents:10018}}},
  revisionEvidence:{revisionId:"246bb7ec-a8c6-458d-be4c-7fdbb94249f1",revisionCreatedAt:"2026-12-26T19:00:00Z",
   adjustmentCreatedAt:"2026-12-26T19:01:00Z",taxVerified:true,noInterveningChanges:true}};
 const stripeSession={...session(),metadata:{...session().metadata,total_cents:"10018"}} as Stripe.Checkout.Session;
 assert.equal(verifiedExistingCheckout(anchored,stripeSession,now),stripeSession.url);
 assert.equal(verifiedExistingCheckout(anchored,{...session(),amount_total:1},now),null);
 for(const evidence of [
  {...anchored.revisionEvidence,noInterveningChanges:false},
  {...anchored.revisionEvidence,taxVerified:false},
  {...anchored.revisionEvidence,revisionId:"other"},
  {...anchored.revisionEvidence,adjustmentCreatedAt:"2026-12-26T22:00:00Z"},
  {...anchored.revisionEvidence,revisionCreatedAt:"2026-12-26T22:00:00Z"}
 ])assert.equal(verifiedExistingCheckout({...anchored,revisionEvidence:evidence},stripeSession,now),null);
 assert.equal(verifiedExistingCheckout({...anchored,booking:{...anchored.booking,tax_cents:769}},stripeSession,now),null);
 assert.equal(verifiedExistingCheckout({...anchored,blocked:true},stripeSession,now),null);
 assert.equal(verifiedExistingCheckout(anchored,{...stripeSession,payment_status:"paid"},now),null);
});
