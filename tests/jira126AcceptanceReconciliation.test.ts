import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("operation detail renders schedules and activity in the business timezone", async () => {
  const page = await read("app/tech/rental-operations/[operationId]/page.tsx");
  assert.match(page, /from\("businesses"\)\.select\("timezone"\)/);
  assert.match(page, /formatRentalOperationDateTime\(operation\.starts_at,businessTimezone\)/);
  assert.match(await read("lib/rentalOperationDateTime.ts"), /timeZoneName: "short"/);
});

test("parent completion is guarded by both operations and pickup checklist", async () => {
  const migration = await read("supabase/migrations/20261210000100_jira126_operation_reconciliation.sql");
  assert.match(migration, /rental_job_completion_ready/);
  assert.match(migration, /status<>'completed'/);
  assert.match(migration, /phase='pickup'/);
  assert.match(migration, /guard_rental_job_completion/);
  assert.match(migration, /reconcile_rental_parent_after_operation_v1/);
});

test("operation activity is employee-attributed and deduplicated into the parent feed", async () => {
  const migration = await read("supabase/migrations/20261210000100_jira126_operation_reconciliation.sql");
  assert.match(migration, /actor_employee_id/);
  assert.match(migration, /rental_operation_event:'\|\|new\.id::text/);
  assert.match(migration, /on conflict \(job_id,source_key\) do nothing/);
});

test("parent assignment backfill only inherits exact parent matches", async () => {
  const migration = await read("supabase/migrations/20261210000100_jira126_operation_reconciliation.sql");
  assert.match(migration, /a\.technician_id=ja\.technician_id/);
  assert.match(migration, /a\.assignment_source='explicit'/);
});

test("billing failures remain visible while successful zero-dollar completion stays quiet", async () => {
  const action = await read("app/tech/rental-actions.ts");
  assert.match(action, /Billing requires office attention/);
  assert.match(action, /!billing\.ok \|\| billing\.action === "payment_failed"/);
});

test("authorized employees can save pickup manifest progress from the parent job page", async () => {
  const page = await read("app/app/[businessSlug]/jobs/[jobId]/page.tsx");
  const actions = await read("app/app/[businessSlug]/jobs/actions.ts");
  assert.match(page, /RentalEquipmentManifestSection manifest=\{manifest\}[\s\S]*action=\{canManageCustomers\(role\)\?saveRentalManifestProgress/);
  assert.match(actions, /saveAuthorizedRentalManifestProgress/);
  assert.match(actions, /Loading checklist saved/);
  assert.match(actions, /Pickup checklist saved/);
});

test("forward-only pickup readiness uses application keys and keeps completed phases immutable", async () => {
  const migration = await read("supabase/migrations/20261212190000_jira126_pickup_resource_readiness.sql");
  const harness = await read("scripts/jira126_postgres_behavioral.sql");
  assert.match(migration, /'inventory:' \|\| r\.resource_inventory_item_id::text/);
  assert.match(migration, /sum\(r\.quantity\)::bigint/);
  assert.match(migration, /progress\.quantity is distinct from required\.required_quantity/);
  assert.match(migration, /guard_completed_rental_manifest_phase_v1/);
  assert.match(harness, /node --import tsx scripts\/jira126_manifest_keys\.ts/);
  assert.match(harness, /Partial pickup incorrectly satisfied readiness/);
  assert.match(harness, /Outstanding balance changed during reconciliation/);
});

test("assignment mutations and owner selectors use the shared eligibility contract", async () => {
  const migration = await read("supabase/migrations/20261212191000_jira126_assignment_eligibility.sql");
  assert.match(migration, /e\.employment_status='active'/);
  assert.match(migration, /e\.auth_user_id=t\.member_user_id/);
  assert.match(migration, /m\.role in \('owner','admin','manager','staff'\)/);
  for (const signature of ["set_job_primary_technician", "set_job_technicians", "set_rental_operation_assignment_v1", "sync_rental_parent_assignment_v1"])
    assert.match(migration, new RegExp(`create or replace function public\\.${signature}`));
  const owner = await read("app/app/[businessSlug]/jobs/[jobId]/page.tsx");
  assert.match(owner, /from\("assignable_technician_directory_v1"\)/);
});

test("the executable PostgreSQL gate asserts pickup reconciliation across all authoritative records", async () => {
  const sql = await read("scripts/jira126_postgres_behavioral.sql");
  assert.match(sql, /reconcile_rental_parent_after_operation_v1\(v_pickup\)/);
  assert.match(sql, /where id=v_job and status='completed'/);
  assert.match(sql, /where id=v_booking and status='completed'/);
  assert.match(sql, /Completed booking still consumes inventory availability/);
  assert.match(sql, /v_other_user uuid := '12600000-0000-0000-0000-000000000013'/);
  assert.match(sql, /\\ir jira126_postgres_fixture\.sql/);
  assert.match(sql, /Deterministic rental operation fixtures are missing/);
});

test("completed rental bookings are an additive terminal status in the migrated contract", async () => {
  const migration = await read("supabase/migrations/20261211170000_allow_completed_rental_booking_status.sql");
  assert.match(migration, /drop constraint if exists bookings_status_check/);
  assert.match(migration, /status in \('pending_payment','paid','confirmed','completed','cancelled','expired','refunded'\)/);
  assert.match(migration, /active inventory queries intentionally exclude it/);
});
