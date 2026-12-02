import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const migration=readFileSync(new URL("../supabase/migrations/20261202000100_assisted_rental_booking_v2.sql",import.meta.url),"utf8");
test("v2 preserves legacy RPC and delegates timed reservation locking to the canonical function",()=>{
 assert.match(migration,/create_assisted_rental_booking_v2/);assert.doesNotMatch(migration,/create or replace function public\.create_assisted_rental_booking\(/);
 assert.match(migration,/create_public_booking_quantities_timed\(/);assert.match(migration,/pg_advisory_xact_lock/);assert.match(migration,/v_start_date/);assert.match(migration,/v_end_date/);assert.match(migration,/v_start_time/);assert.match(migration,/v_end_time/);
});
test("v2 stores authoritative financial snapshots and rejects public RPC execution",()=>{
 for(const field of ["subtotal_cents","discount_cents","delivery_fee_cents","tax_cents","total_cents","deposit_cents","balance_due_cents","tax_snapshot","discount_snapshot","quoteFingerprint"])assert.match(migration,new RegExp(field));
 assert.match(migration,/revoke all on function public\.create_assisted_rental_booking_v2[\s\S]*from public,anon,authenticated/);assert.match(migration,/grant execute[\s\S]*to service_role/);
});
test("v2 makes idempotency, add-on validation, and failures transaction-scoped",()=>{
 assert.match(migration,/assisted_request_key/);assert.match(migration,/different quote/);assert.match(migration,/job_addon_catalog/);assert.match(migration,/customer_visible/);assert.match(migration,/visibility='public_future'/);assert.match(migration,/begin;/);assert.match(migration,/commit;/);
});
