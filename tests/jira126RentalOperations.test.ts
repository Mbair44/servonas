import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Jira 126 uses independent non-financial delivery and pickup operations", async () => {
  const migration = await read("supabase/migrations/20261209000500_jira126_rental_operations.sql");
  assert.match(migration, /create table if not exists public\.rental_operations/);
  assert.match(migration, /operation_type text not null check \(operation_type in \('delivery','pickup'\)\)/);
  assert.match(migration, /unique index if not exists rental_operations_booking_type_unique/);
  assert.match(migration, /rental_operation_assignments/);
  assert.match(migration, /rental_operation_events/);
  assert.match(migration, /business_members/);
  assert.match(migration, /transition_assigned_rental_operation_v1/);
  assert.match(migration, /on conflict\(booking_id,operation_type\)/);
});

test("Jira 126 disambiguates operation assignment embeddings for employee and owner views", async () => {
  const home = await read("app/tech/page.tsx");
  const owner = await read("app/app/[businessSlug]/jobs/[jobId]/page.tsx");
  assert.match(home, /rental_operations!rental_operation_assignments_operation_id_fkey!inner\(/);
  assert.match(owner, /rental_operation_assignments!rental_operation_assignments_operation_id_fkey\(/);
  assert.doesNotMatch(home, /rental_operations!inner\(/);
  assert.doesNotMatch(owner, /rental_operation_assignments\(/);
});

test("Jira 126 operation mutation is assignment-scoped, replay-safe, and role-neutral", async () => {
  const migration = await read("supabase/migrations/20261209000500_jira126_rental_operations.sql");
  assert.match(migration, /assignment_role text not null default 'primary' check \(assignment_role in \('primary','secondary'\)\)/);
  assert.match(migration, /a\.is_active/);
  assert.match(migration, /t\.member_user_id=auth\.uid\(\)/);
  assert.match(migration, /e\.is_active/);
  assert.match(migration, /m\.role in \('owner','admin','manager','staff'\)/);
  assert.match(migration, /select \* into v_existing[\s\S]*request_id=p_request_id/);
  assert.match(migration, /update public\.rental_operations set status=p_status/);
});

test("Jira 126 Field App separates operation completion from pickup billing", async () => {
  const action = await read("app/tech/rental-actions.ts");
  const home = await read("app/tech/page.tsx");
  assert.match(action, /transition_assigned_rental_operation_v1/);
  assert.match(action, /operation\.operation_type === "pickup" \? "pickup_en_route"/);
  assert.match(action, /operation\.operation_type === "delivery" && operation\.job_id/);
  assert.match(home, /rental_operation_assignments/);
  assert.match(home, /rental_operations!rental_operation_assignments_tenant_fk!inner/);
  assert.match(home, /operation_type === "delivery" \? "Delivery" : "Pickup"/);
});
