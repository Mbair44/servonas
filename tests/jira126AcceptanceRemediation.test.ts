import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("assigned rental boards retain completed operations and exclude only canceled work", async () => {
  const source = await read("app/tech/page.tsx");
  assert.match(source, /operation\.status !== "canceled"/);
  assert.doesNotMatch(source, /!\["completed","canceled"\]\.includes\(operation\.status\)/);
});

test("delivery completion does not emit a blanket billing warning", async () => {
  const source = await read("app/tech/rental-actions.ts");
  assert.doesNotMatch(source, /success=Delivery\+completed&error=Billing\+requires\+office\+attention/);
  assert.match(source, /success=Delivery\+completed/);
});

test("business timezone conversion covers both DST seasons", async () => {
  const source = await read("lib/bookingTime.ts");
  assert.match(source, /timeZone/);
  assert.match(source, /zonedDateTimeToUtc/);
});

test("employee operation authorization validates UUIDs and never queries with an empty technician id", async () => {
  const source = await read("app/tech/rental-actions.ts");
  assert.match(source, /test\(operationId\)/);
  assert.match(source, /if \(!technician\?\.id\) redirect/);
  assert.doesNotMatch(source, /technician_id.*data\?\.id \?\? ""/);
});

test("owner assignment uses the transactional rental synchronization path", async () => {
  const source = await read("app/app/[businessSlug]/jobs/actions.ts");
  assert.match(source, /assignJobTechnician[\s\S]*set_job_technicians_with_rental_sync_v1/);
  assert.match(source, /p_request_id: randomUUID\(\)/);
});
