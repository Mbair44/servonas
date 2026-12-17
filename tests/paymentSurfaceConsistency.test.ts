import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {authoritativeBookingBalance} from "../lib/financial/rentalCompletionBalance.ts";

const receipt=readFileSync(new URL("../app/receipt/[token]/page.tsx",import.meta.url),"utf8");
const manage=readFileSync(new URL("../app/manage-booking/[token]/page.tsx",import.meta.url),"utf8");
const pay=readFileSync(new URL("../app/api/manage-booking/[token]/pay/route.ts",import.meta.url),"utf8");

test("booking payment surfaces derive remaining balance from authoritative paid amount",()=>{
 assert.equal(authoritativeBookingBalance(18500,9250,9250),9250); // deposit / partial
 assert.equal(authoritativeBookingBalance(18500,18500,9250),0); // final payment with stale aggregate
 assert.equal(authoritativeBookingBalance(18500,18500,0),0); // full upfront
 assert.equal(authoritativeBookingBalance(18500,18500,9250,9250),9250); // partial refund reopens the balance
 assert.match(receipt,/authoritativeBookingBalance/);
 assert.match(manage,/authoritativeBookingBalance/);
 assert.match(pay,/authoritativeBookingBalance/);
 assert.match(pay,/already paid in full/);
});

test("payment fulfillment and webhook paths retain duplicate-delivery guards",()=>{
 const service=readFileSync(new URL("../lib/financial/customerBalancePaymentFulfillment.ts",import.meta.url),"utf8");
 const webhook=readFileSync(new URL("../app/api/stripe/webhook/route.ts",import.meta.url),"utf8");
 assert.match(service,/apply_customer_balance_payment/);
 assert.match(service,/paymentReference:paymentIntentId/);
 assert.match(webhook,/provider_event_id:event.id/);
 assert.match(webhook,/duplicate:true/);
});
