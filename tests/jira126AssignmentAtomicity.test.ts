import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20261209000600_jira126_assignment_schedule_controls.sql", "utf8");
const actions = fs.readFileSync("app/app/[businessSlug]/jobs/actions.ts", "utf8");

test("parent assignment uses one transactional rental synchronization RPC", () => {
  assert.match(migration, /set_job_technicians_with_rental_sync_v1/);
  assert.match(migration, /perform public\.set_job_technicians\(p_job_id,p_technician_ids\)/);
  assert.match(migration, /perform public\.sync_rental_parent_assignment_v1\(p_job_id,v_technician_id,p_request_id\)/);
  assert.match(actions, /supabase\.rpc\("set_job_technicians_with_rental_sync_v1"/);
  assert.doesNotMatch(actions, /supabase\.rpc\("sync_rental_parent_assignment_v1"/);
  const assignAction = actions.slice(actions.indexOf("export async function assignJobTechnician"));
  assert.match(assignAction, /supabase\.rpc\("set_job_technicians_with_rental_sync_v1"/);
  assert.doesNotMatch(assignAction, /supabase\.rpc\("set_job_technicians"/);
});

test("rental assignment reconciliation is explicitly read-only", () => {
  const report = fs.readFileSync("scripts/jira126-rental-assignment-reconciliation.sql", "utf8");
  assert.match(report, /reconciliation_result/);
  assert.match(report, /preserve_explicit_override/);
  assert.match(report, /excluded_completed/);
  assert.match(report, /must not be[\s\S]*replaced with an UPDATE/);
});
