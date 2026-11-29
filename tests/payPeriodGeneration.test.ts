import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const migration=readFileSync("supabase/migrations/20261129000200_pay_period_generation_rpc.sql","utf8");

test("pay-period generation RPC is tenant-authorized, locked, bounded, and idempotent",()=>{
 assert.match(migration,/create or replace function public\.generate_pay_periods/);
 assert.match(migration,/security definer/);
 assert.match(migration,/set search_path=public/);
 assert.match(migration,/has_business_role\(p_business_id,array\['owner','admin'\]\)/);
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/p_period_count>24/);
 assert.match(migration,/cadence in \('weekly','biweekly'\)/);
 assert.match(migration,/semimonthly/);
 assert.match(migration,/Schedule revision effective/);
 assert.match(migration,/historical periods were not changed/);
 assert.match(migration,/revoke all on function public\.generate_pay_periods/);
 assert.match(migration,/grant execute on function public\.generate_pay_periods[^\n]* to authenticated/);
});
