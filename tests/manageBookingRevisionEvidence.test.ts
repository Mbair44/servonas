import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {readCheckoutSnapshot,verifiedExistingCheckout} from "../lib/bookingManage/existingCheckout";

const revision="11111111-1111-4111-8111-111111111111";
const claimTime="2026-12-26T06:41:27.554Z";
const now=Date.parse("2026-12-26T20:00:00Z");
function fixture(){
 const tables:Record<string,Record<string,unknown>[]>={
  bookings:[{id:"booking",business_id:"tenant",job_id:"job",status:"confirmed",
   updated_at:"2026-12-26T16:00:06.730Z",subtotal_cents:13214,discount_cents:3964,tax_cents:768,
   total_cents:10018,amount_paid_cents:2085,refunded_cents:0,balance_due_cents:7933,
   payment_reconciliation_status:"clear",assisted_pricing_snapshot:{rentalAmendmentCurrent:{
    revisionId:revision,subtotalCents:13214,discountCents:3964,taxCents:768,totalCents:10018}}}],
  p0_booking_checkout_claims:[{id:"claim",business_id:"tenant",booking_id:"booking",status:"active",
   session_id:"cs_test_fixture",amount_cents:7933,created_at:claimTime}],
  business_payment_accounts:[{business_id:"tenant",provider:"stripe",provider_account_id:"acct_test",
   charges_enabled:true,payouts_enabled:true,onboarding_status:"complete"}],
  payments:[{business_id:"tenant",booking_id:"booking",id:"deposit",status:"succeeded",amount_cents:2085,refunded_amount_cents:0}],
  booking_amendment_refund_intents:[],rental_deposit_checkout_attempts:[],completed_job_payment_operations:[],
  booking_amendment_financial_adjustments:[{business_id:"tenant",booking_id:"booking",revision_id:revision,
   created_at:"2026-12-23T19:03:09Z",tax_reconciliation_status:"verified"}],
  booking_amendments:[],
  booking_amendment_revisions:[{id:revision,business_id:"tenant",booking_id:"booking",status:"committed",
   created_at:"2026-12-23T19:02:58Z"}],
  booking_change_audit:[{business_id:"tenant",booking_id:"booking",created_at:"2026-12-26T06:41:28Z",
   change_type:"balance_payment_started",payment_reference:"cs_test_fixture",new_values:{amount_cents:7933}},
   {business_id:"tenant",booking_id:"booking",created_at:"2026-12-26T18:16:00Z",change_type:"payment_diagnostic_access"}],
  payment_refunds:[]
 };
 const db={rpc:async()=>({error:null}),from(table:string){
  let rows=[...(tables[table]??[])];
  const q={
   select(){return q;},eq(k:string,v:unknown){rows=rows.filter(r=>r[k]===v);return q;},
   gt(k:string,v:string){rows=rows.filter(r=>String(r[k])>v);return q;},
   in(k:string,v:unknown[]){rows=rows.filter(r=>v.includes(r[k]));return q;},
   is(k:string,v:unknown){rows=rows.filter(r=>r[k]===v);return q;},
   or(){return q;},order(){return q;},limit(n:number){rows=rows.slice(0,n);return q;},
   async maybeSingle(){return {data:rows[0]??null,error:null};},
   then(resolve:(x:unknown)=>void){resolve({data:rows,error:null});}
  };return q;
 }};
 return {tables,db:db as unknown as Parameters<typeof readCheckoutSnapshot>[0]};
}
const session={id:"cs_test_fixture",mode:"payment",status:"open",payment_status:"unpaid",
 expires_at:(now+3600000)/1000,amount_total:7933,currency:"usd",payment_intent:null,
 url:"https://checkout.stripe.com/test-fixture",metadata:{business_id:"tenant",booking_id:"booking",
 payment_kind:"customer_balance",total_cents:"10018"}} as unknown as Stripe.Checkout.Session;

test("later booking timestamp with matching committed revision and ledger permits existing checkout",async()=>{
 const {db}=fixture(),s=await readCheckoutSnapshot(db,"tenant","booking");
 assert.ok(s);assert.equal(verifiedExistingCheckout(s,session,now),session.url);
 assert.equal(await readCheckoutSnapshot(db,"other-tenant","booking"),null);
});
test("intervening amendment or missing revision evidence blocks reuse",async()=>{
 const {db,tables}=fixture();
 tables.booking_change_audit.push({business_id:"tenant",booking_id:"booking",created_at:"2026-12-26T16:00:00Z",change_type:"rental_items_amended"});
 let s=await readCheckoutSnapshot(db,"tenant","booking");
 assert.ok(s);assert.equal(verifiedExistingCheckout(s,session,now),null);
 tables.booking_change_audit.pop();tables.booking_amendment_revisions=[];
 s=await readCheckoutSnapshot(db,"tenant","booking");
 assert.ok(s);assert.equal(verifiedExistingCheckout(s,session,now),null);
});

test("missing checkout audit reports revision_unverified",async()=>{
 const {db,tables}=fixture();
 tables.booking_change_audit=tables.booking_change_audit.filter(r=>r.change_type!=="balance_payment_started");
 const s=await readCheckoutSnapshot(db,"tenant","booking");
 assert.ok(s);
 const {checkoutRejectionReason}=await import("../lib/bookingManage/existingCheckout");
 assert.equal(checkoutRejectionReason(s),"revision_unverified");
});
