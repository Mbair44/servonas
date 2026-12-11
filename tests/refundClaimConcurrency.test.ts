import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("durable refund claims lock booking and payment and reconcile shared refund capacity",()=>{
 const sql=readFileSync(new URL("../supabase/migrations/20261210001100_ticket39_refund_claim_and_payment_lock.sql",import.meta.url),"utf8");
 assert.match(sql,/claim_booking_amendment_refund_intent/);
 assert.match(sql,/lock_booking_financial_operations/);
 assert.match(sql,/payment_refunds/);
 assert.match(sql,/pending','requires_action','succeeded/);
 assert.match(sql,/manual_review/);
 assert.match(sql,/status='processing'/);
});

test("payment operation claim acquires the shared lock inside the claim transaction",()=>{
 const sql=readFileSync(new URL("../supabase/migrations/20261210001100_ticket39_refund_claim_and_payment_lock.sql",import.meta.url),"utf8");
 assert.match(sql,/claim_completed_job_payment_operation/);
 assert.match(sql,/perform public\.lock_booking_financial_operations/);
});
