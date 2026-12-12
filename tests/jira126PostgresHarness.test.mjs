import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("employee invitation fixture emails are unique within each tenant", async () => {
  const sql = await read("scripts/employee_onboarding_identity_behavioral.sql");
  const insertBlocks = [...sql.matchAll(/insert into public\.business_invitations[\s\S]*?values([\s\S]*?);/gi)];
  assert.ok(insertBlocks.length >= 3, "audit every invitation fixture insert");
  const emailsByBusiness = new Map();
  for (const block of insertBlocks) {
    const rows = [...block[1].matchAll(/\(\s*('[^']*'|v_[a-z_]+)\s*,\s*('[^']*'|v_[a-z_]+)\s*,\s*'([^']+)'/gi)];
    assert.ok(rows.length > 0, "invitation insert must have parseable fixture rows");
    for (const row of rows) {
      const business = row[2];
      const email = row[3].toLowerCase();
      const emails = emailsByBusiness.get(business) ?? new Set();
      assert.ok(!emails.has(email), `duplicate invitation email ${email} for ${business}`);
      emails.add(email);
      emailsByBusiness.set(business, emails);
    }
  }
  assert.match(sql, /12800000-0000-0000-0000-000000000037',v_business,'other-employee-128@example\.test'/);
});

test("Jira #126 behavioral SQL uses a complete deterministic disposable fixture", async () => {
  const fixture = await read("scripts/jira126_postgres_fixture.sql");
  const behavioral = await read("scripts/jira126_postgres_behavioral.sql");
  for (const relation of ["public.businesses", "auth.users", "public.business_members", "public.technician_profiles", "public.customers", "public.jobs", "public.inventory_items", "public.bookings", "public.booking_items", "public.booking_inventory_reservations"]) {
    const [schema, table] = relation.split(".");
    assert.match(fixture, new RegExp(`insert into ${schema}\\.${table}\\b`, "i"), `missing ${relation} fixture`);
  }
  assert.match(fixture, /business_members_sync_employee/i);
  assert.match(fixture, /insert into public\.rental_listing_inventory_requirements/i);
  assert.match(fixture, /select id as jira126_tech_employee_id[\s\S]*from public\.employees/i);
  assert.match(fixture, /update public\.bookings set status='confirmed'/i);
  assert.match(fixture, /count\(\*\) from public\.rental_operations where booking_id=.*<>2/is);
  assert.match(behavioral, /\\ir jira126_postgres_fixture\.sql/);
  assert.doesNotMatch(behavioral, /No disposable booking\/job fixture available|select b\.business_id,b\.id,b\.job_id into/i);
  assert.match(behavioral, /rollback;\s*select 'PASS:/i);
});

test("concurrency harness resolves psql, commits fixtures, uses separate sessions, and cleans up", async () => {
  const script = await read("scripts/jira126_postgres_concurrent.sh");
  assert.match(script, /\$PG_BIN_DIR\/bin\/psql/);
  assert.match(script, /command -v psql/);
  assert.match(script, /-z "\$psql_bin" \|\| ! -x "\$psql_bin"/);
  assert.match(script, /jira126_postgres_concurrent_setup\.sql/);
  assert.match(script, /PGAPPNAME=jira126-concurrency-a/);
  assert.match(script, /PGAPPNAME=jira126-concurrency-b/);
  assert.match(script, /pg_backend_pid\(\)/);
  assert.match(script, /first_pid.*second_pid/s);
  assert.match(script, /\"replayed\": false/);
  assert.match(script, /\"replayed\": true/);
  assert.match(script, /jira126_postgres_fixture_cleanup\.sql/);
  assert.match(await read("scripts/jira126_postgres_concurrent_setup.sql"), /begin;[\s\S]*commit;/i);
});

test("independent PostgreSQL gates run after migration rehearsal despite unrelated failures", async () => {
  const workflow = await read(".github/workflows/phase1d-financial-validation.yml");
  for (const gate of [
    "Jira #128/#129/#130 employee onboarding identity behavioral gate",
    "Jira #127 financial authorization assertions",
    "Jira #126 rental operations PostgreSQL behavioral gate",
    "Jira #126 concurrent assignment and idempotency gate",
    "Jira #127 executable PostgreSQL behavioral authorization",
    "Jira #127 overlapping collection transactions",
    "Phase 2A reservation 117 audit fixture",
  ]) {
    const block = workflow.split(`- name: ${gate}`)[1]?.split("\n      - name:")[0];
    assert.ok(block, `workflow gate missing: ${gate}`);
    assert.match(block, /always\(\).*steps\.migration_rehearsal\.outcome == 'success'/s, `${gate} should run after unrelated gate failures`);
  }
  assert.match(workflow, /phase2a_reservation_fixture\.outcome == 'success'/);
});
