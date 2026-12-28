import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {collectibleDeposit} from "../lib/bookingManage/depositObligation.ts";
import {supersedeRentalDepositCheckout} from "../lib/communications/supersedeRentalDepositCheckout.ts";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";

const booking={status:"pending_payment",total_cents:14955,deposit_cents:7000,amount_paid_cents:0,refunded_cents:0,balance_due_cents:7955};
test("pending booking collects the deposit and rejects inconsistent or refunded balances",()=>{
 assert.equal(collectibleDeposit(booking),7000);
 assert.equal(collectibleDeposit({...booking,amount_paid_cents:1000}),6000);
 assert.equal(collectibleDeposit({...booking,balance_due_cents:123}),null);
 assert.equal(collectibleDeposit({...booking,refunded_cents:100}),null);
});
test("portal and payment endpoint use the deposit obligation before balance checkout reuse",()=>{
 const page=readFileSync("app/manage-booking/[token]/page.tsx","utf8");
 const route=readFileSync("app/api/manage-booking/[token]/pay/route.ts","utf8");
 assert.match(page,/booking.status!=="pending_payment"&&Boolean\(claimHistory/);
 assert.match(page,/label=\{`Pay \$\{money\(payment.due\)\}/);
 assert.match(route,/b.status==="pending_payment"\?collectibleDeposit\(b\):recoveryBalance\(b\)/);
});
test("supersede checks identity and payment state before retiring the same attempt",async()=>{
 let state="open",expired=0;const calls:string[]=[];
 const session=()=>({id:"cs",mode:"payment",currency:"usd",amount_total:7000,status:state,payment_status:"unpaid",
  payment_intent:{status:"requires_payment_method"},metadata:{booking_id:"b",business_id:"t",payment_kind:"rental_deposit_request"}});
 const stripe={checkout:{sessions:{retrieve:async()=>session(),expire:async()=>{expired++;state="expired";}}}} as unknown as Stripe;
 const db={rpc:async(name:string)=>{calls.push(name);return name==="claim_rental_deposit_attempt"?{data:{id:"attempt",session_id:"cs"}}:{data:true};}} as unknown as SupabaseClient;
 await supersedeRentalDepositCheckout(db,stripe,{businessId:"t",bookingId:"b",account:"acct",amount:7000});
 assert.equal(expired,1);assert.deepEqual(calls,["claim_rental_deposit_attempt","retire_rental_deposit_attempt"]);
 state="complete";calls.length=0;
 await assert.rejects(supersedeRentalDepositCheckout(db,stripe,{businessId:"t",bookingId:"b",account:"acct",amount:7000}));
 assert.equal(expired,1);assert.deepEqual(calls,["claim_rental_deposit_attempt"]);
});
