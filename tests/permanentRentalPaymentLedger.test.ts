import {strict as assert} from "node:assert";
import {test} from "node:test";
import {readFileSync} from "node:fs";
const migration=readFileSync(new URL("../supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql",import.meta.url),"utf8");
const fulfillment=readFileSync(new URL("../lib/financial/customerBalancePaymentFulfillment.ts",import.meta.url),"utf8");
const webhook=readFileSync(new URL("../app/api/stripe/webhook/route.ts",import.meta.url),"utf8");
test("rental payments have a tenant-scoped canonical ledger transaction",()=>{assert.match(migration,/record_rental_stripe_payment/);assert.match(migration,/for update/);assert.match(migration,/payments_booking_intent_unique/);assert.match(migration,/Conflicting Stripe payment replay/);assert.match(migration,/p_business_id/);});
test("direct rental balance payments use the canonical ledger",()=>{assert.match(fulfillment,/record_rental_stripe_payment/);assert.doesNotMatch(fulfillment,/apply_customer_balance_payment/);});
test("initial rental webhooks persist payment evidence before completion",()=>{const persist=webhook.indexOf('"persist_payment_ledger"'),complete=webhook.indexOf('"webhook_ledger_complete"');assert.ok(persist>0&&persist<complete);assert.match(webhook,/p_payment_purpose:"deposit"/);});
test("historical Stripe charges without application fees record zero platform fee",()=>{
 assert.match(webhook,/Number\(charge\?\.application_fee_amount\?\?0\)/);
 assert.match(webhook,/netAmountCents=amountPaidCents-processingFeeCents-platformFeeCents/);
});
