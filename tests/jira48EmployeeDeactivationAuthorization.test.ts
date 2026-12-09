import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261209000100_jira48_employee_deactivation_authorization.sql"),
  "utf8",
);
const policyMigration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261209000200_jira48_policy_privilege_reconciliation.sql"),
  "utf8",
);

test("Jira #48 deactivation remediation checks linked employee activity", () => {
  assert.match(migration, /join public\.employees employee/);
  assert.match(migration, /employee\.is_active=true/);
  assert.match(migration, /public\.is_assigned_technician\(job\.business_id,job\.id\)/);
  assert.match(migration, /assignment\.assignment_role='primary'/);
});

test("Jira #48 deactivation remediation preserves restricted function grants", () => {
  assert.match(migration, /revoke all on function public\.is_assigned_technician\(uuid,uuid\) from public/);
  assert.match(migration, /grant execute on function public\.is_assigned_technician\(uuid,uuid\) to authenticated,service_role/);
  assert.match(migration, /revoke all on function public\.technician_can_access_customer\(uuid,uuid\) from public/);
  assert.match(migration, /revoke all on function public\.technician_can_access_location\(uuid,uuid\) from public/);
});

test("Jira #48 reconciliation removes broad member policies and client TRUNCATE", () => {
  assert.match(policyMigration, /drop policy if exists "members can view jobs"/);
  assert.match(policyMigration, /create policy "office and assigned technicians view jobs"/);
  assert.match(policyMigration, /revoke truncate on public\.employees/);
  assert.match(policyMigration, /from public,anon,authenticated/);
});
