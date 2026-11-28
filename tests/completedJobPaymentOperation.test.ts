import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read=(file:string)=>readFile(new URL(`../${file}`,import.meta.url),"utf8");

test("completed-job automatic charging persists one operation before Stripe",async()=>{
 const [sql,billing]=await Promise.all([read("supabase/migrations/20261118000300_completed_job_payment_operations.sql"),read("lib/financial/recurringBilling.ts")]);
 assert.match(sql,/unique \(business_id,invoice_id,provider_account_id,obligation_key\)/);
 assert.match(sql,/insert into public\.payments/);
 assert.match(sql,/insert into public\.payment_attempts/);
 assert.match(sql,/completed-job-operation:/);
 assert.match(billing,/claim_completed_job_payment_operation/);
 assert.match(billing,/const attemptKey=String\(operation\.stripe_idempotency_key\)/);
 assert.match(billing,/idempotencyKey:attemptKey/);
 assert.doesNotMatch(billing,/const paymentKey=crypto\.randomUUID\(\)/);
});

test("ambiguous provider failures quarantine instead of creating a fresh charge",async()=>{
 const [sql,billing,webhook]=await Promise.all([read("supabase/migrations/20261118000300_completed_job_payment_operations.sql"),read("lib/financial/recurringBilling.ts"),read("app/api/stripe/webhook/route.ts")]);
 assert.match(sql,/status in \('ready','provider_pending','quarantined','resolved','failed'\)/);
 assert.match(sql,/quarantine_completed_job_payment_operation/);
 assert.match(billing,/quarantine_completed_job_payment_operation/);
 assert.match(billing,/payment_operation_quarantined/);
 assert.match(webhook,/resolve_completed_job_payment_operation/);
});
