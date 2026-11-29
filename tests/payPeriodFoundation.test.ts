import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const migration=readFileSync("supabase/migrations/20261129000100_pay_period_schedule_foundation.sql","utf8");
test("pay period foundation preserves immutable tenant-scoped schedule history",()=>{
 assert.match(migration,/create table public\.pay_period_schedule_revisions/);
 assert.match(migration,/cadence in\('weekly','biweekly','semimonthly','monthly'\)/);
 assert.match(migration,/payday_offset_days/);
 assert.match(migration,/pay_period_schedule_revisions_immutable/);
 assert.match(migration,/foreign key\(business_id,schedule_revision_id\)/);
 assert.match(migration,/pay_periods_exact_boundary_unique/);
 assert.match(migration,/pay_periods_tenant_date_range_excl/);
 assert.match(migration,/daterange\(starts_on,ends_on,'\[\]'\)/);
 assert.match(migration,/owners admins create pay period schedules/);
 assert.doesNotMatch(migration,/for all to authenticated/);
});
