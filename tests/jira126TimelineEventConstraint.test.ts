import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("forward migration preserves job timeline events and permits both operation projections", async () => {
  const migration = await read("supabase/migrations/20261210000800_jira126_timeline_event_types.sql");
  for (const eventType of ["job_created", "job_scheduled", "technician_assigned", "status_changed", "note_added", "note_edited", "photo_uploaded", "photo_removed", "job_rescheduled", "job_cancelled", "job_completed", "rental_operation_status", "rental_operation_assignment"]) {
    assert.match(migration, new RegExp(`'${eventType}'`));
  }
  assert.match(migration, /drop constraint if exists job_timeline_events_event_type_check/);
  assert.match(migration, /add constraint job_timeline_events_event_type_check/);
});

test("activity projection triggers use only the newly allowed operation event types", async () => {
  const migration = await read("supabase/migrations/20261210000700_jira126_activity_attribution_correction.sql");
  assert.match(migration, /'rental_operation_status'/);
  assert.match(migration, /'rental_operation_assignment'/);
});
