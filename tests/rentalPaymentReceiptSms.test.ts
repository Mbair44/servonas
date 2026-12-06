import test from "node:test";
import assert from "node:assert/strict";
import {rentalLifecycleSmsBody} from "../lib/communications/rentalLifecycleSms.ts";
import {authoritativeBookingBalance} from "../lib/financial/rentalCompletionBalance.ts";

test("a fully paid rental receipt never repeats the received payment as a balance",()=>{
 const balance=authoritativeBookingBalance(10125,10125,10125);
 assert.equal(balance,0);
 const body=rentalLifecycleSmsBody("payment_receipt","Copper State Bounce",["Monsoon Madness Inflatable Pool"],"2026-11-02",{amountCents:10125,balanceDueCents:balance,receiptUrl:"https://example.com/receipt/token"});
 assert.match(body,/paid in full/i);
 assert.doesNotMatch(body,/Remaining balance:/);
 assert.match(body,/View your receipt and full charges: https:\/\/example\.com\/receipt\/token/);
});

test("payment receipt wording distinguishes partial and final payments",()=>{
 const partial=rentalLifecycleSmsBody("payment_receipt","Copper State Bounce",["Tent"],"2026-11-02",{amountCents:9250,balanceDueCents:9250});
 assert.match(partial,/Payment received!.*\$92\.50/);
 assert.match(partial,/Remaining balance: \$92\.50/);
 const final=rentalLifecycleSmsBody("payment_receipt","Copper State Bounce",["Tent"],"2026-11-02",{amountCents:9250,balanceDueCents:0});
 assert.match(final,/paid in full/i);
 assert.doesNotMatch(final,/Remaining balance:/);
});
