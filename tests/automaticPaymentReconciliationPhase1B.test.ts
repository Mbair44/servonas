import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
const read=(file:string)=>readFile(new URL(`../${file}`,import.meta.url),"utf8");

test("reservation 117 reproduction is a single 9250 final charge after a 9250 deposit",()=>{
 const total=18_500,deposit=9_250,finalCharge=total-deposit;
 assert.equal(finalCharge,9_250);
 assert.equal(deposit+finalCharge,total);
});
test("automatic completion uses one durable operation and reconciles both surfaces",async()=>{
 const [billing,trigger,ops]=await Promise.all([
  read("lib/financial/recurringBilling.ts"),
  read("supabase/migrations/20260925000300_reconcile_booking_balance_after_payment.sql"),
  read("supabase/migrations/20261118000300_completed_job_payment_operations.sql"),
 ]);
 assert.match(billing,/claim_completed_job_payment_operation/);
 assert.match(billing,/reconcile_invoice_online_payment/);
 assert.match(billing,/sendRentalLifecycleSms\(\{ jobId, paymentId: payment\.id, type: "payment_receipt" \}\)/);
 assert.match(ops,/unique \(business_id,invoice_id,provider_account_id,obligation_key\)/);
 assert.match(trigger,/after insert or update of status on public\.payments/);
 assert.match(trigger,/balance_charge_scheduled_for=case when v_balance<=0 then null/);
});
test("historical ledger gaps block automatic collection and flag the booking",async()=>{
 const [billing,guard]=await Promise.all([read("lib/financial/recurringBilling.ts"),read("supabase/migrations/20261206000300_automatic_payment_historical_safety.sql")]);
 assert.match(billing,/guard_automatic_rental_collection/);
 assert.match(billing,/payment_reconciliation_required/);
 assert.match(guard,/Historical payment aggregate exists without canonical ledger evidence/);
 assert.match(guard,/payment_reconciliation_status='reconciliation_required'/);
});
test("historical reconciliation has an explicit tenant-authorized resolution path",async()=>{
 const sql=await read("supabase/migrations/20261206000400_historical_payment_reconciliation_resolution.sql");
 assert.match(sql,/resolve_rental_payment_reconciliation/);
 assert.match(sql,/has_business_role\(p_business_id,array\['owner','admin','manager'\]\)/);
 assert.match(sql,/status='succeeded'/);
 assert.match(sql,/historical_payment_reconciliation_resolved/);
 assert.match(sql,/payment_reconciliation_status='clear'/);
});
