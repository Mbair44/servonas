import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const atomicSql = readFileSync(
  new URL("../scripts/phase2c_booking_amendment_lifecycle_atomic.sql", import.meta.url),
  "utf8",
);

test("atomic lifecycle release aborts when inherited anonymous SELECT remains", () => {
  assert.match(
    atomicSql,
    /if has_table_privilege\('anon','public\.booking_amendment_lifecycle_events','select'\) then\s+raise exception 'anon retains SELECT privilege';/,
  );
  assert.match(atomicSql, /revoke all privileges on table public\.booking_amendment_lifecycle_events/);
  assert.match(atomicSql, /begin;[\s\S]*commit;\s*$/);
});
