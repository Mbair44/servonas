import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {authoritativeBookingBalance} from "../lib/financial/rentalCompletionBalance.ts";

const receipt=readFileSync(new URL("../app/receipt/[token]/page.tsx",import.meta.url),"utf8");
const manage=readFileSync(new URL("../app/manage-booking/[token]/page.tsx",import.meta.url),"utf8");
const pay=readFileSync(new URL("../app/api/manage-booking/[token]/pay/route.ts",import.meta.url),"utf8");
const email=readFileSync(new URL("../lib/communications/bookingPaymentReceiptEmailService.ts",import.meta.url),"utf8");

test("balance derives from net successful payments after refunds and saved total",()=>{
 assert.equal(authoritativeBookingBalance(18500,9250,9250),9250); // deposit / partial
 assert.equal(authoritativeBookingBalance(18500,18500,9250),0); // final payment with stale aggregate
 assert.equal(authoritativeBookingBalance(18500,18500,0),0); // full upfront
 assert.equal(authoritativeBookingBalance(18500,18500,9250,9250),9250); // partial refund
 assert.match(receipt,/authoritativeBookingBalance/);
 assert.match(manage,/authoritativeBookingBalance/);
 assert.match(pay,/authoritativeBookingBalance/);
 assert.match(email,/authoritativeBookingBalance/);
});

test("fully paid balance entry point is guarded and webhook fulfillment is idempotent",()=>{
 const service=readFileSync(new URL("../lib/financial/customerBalancePaymentFulfillment.ts",import.meta.url),"utf8");
 const webhook=readFileSync(new URL("../app/api/stripe/webhook/route.ts",import.meta.url),"utf8");
 assert.match(pay,/already paid in full/);
 assert.match(service,/apply_customer_balance_payment/);
 assert.match(service,/paymentReference:paymentIntentId/);
 assert.match(webhook,/provider_event_id:event.id/);
 assert.match(webhook,/duplicate:true/);
});
