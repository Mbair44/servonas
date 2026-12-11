import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("automatic amendment refunds enter the existing payment refund ledger and webhook identity",()=>{
 const migration=readFileSync(new URL("../supabase/migrations/20261210001100_ticket39_refund_claim_and_payment_lock.sql",import.meta.url),"utf8");
 const worker=readFileSync(new URL("../lib/financial/amendmentRefundWorker.ts",import.meta.url),"utf8");
 assert.match(migration,/insert into public\.payment_refunds/);
 assert.match(migration,/on conflict \(id\) do nothing/);
 assert.match(worker,/servonas_kind:"invoice_refund"/);
 assert.match(worker,/refund_id:intent\.id/);
});
