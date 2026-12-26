import test from "node:test";
import assert from "node:assert/strict";
import {deliveryFinancialPreview} from "./customerDeliveryAmendment";

const booking={subtotal_cents:5500,discount_cents:0,tax_cents:320,total_cents:5820,amount_paid_cents:2085,
 refunded_cents:0,balance_due_cents:3735,delivery_fee_cents:0,
 tax_snapshot:{settings:{displayMode:"exclusive",taxEnabled:true,calculationMethod:"manual"},
  lines:[{id:"rental",taxCents:320},{id:"delivery",amountCents:0,discountCents:0,taxCents:0}]}};
test("delivery quote preserves collected funds and reconciles revised tax and balance",()=>{
 assert.deepEqual(deliveryFinancialPreview(booking,500,40),{totalCents:6360,balanceDueCents:4275,differenceCents:540});
});
test("ambiguous tax, stale totals, provider tax and overpayment require review",()=>{
 assert.equal(deliveryFinancialPreview({...booking,total_cents:5800},500,40),null);
 assert.equal(deliveryFinancialPreview({...booking,tax_snapshot:{...booking.tax_snapshot,taxLifecycle:{}}},500,40),null);
 assert.equal(deliveryFinancialPreview({...booking,tax_snapshot:{...booking.tax_snapshot,settings:{displayMode:"exclusive",taxEnabled:true,calculationMethod:"automatic"}}},500,40),null);
 assert.equal(deliveryFinancialPreview({...booking,amount_paid_cents:5820,balance_due_cents:0},-1,0),null);
});
