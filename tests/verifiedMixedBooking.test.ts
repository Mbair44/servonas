import test from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedMixedBookingJob } from "../lib/jobs/verifiedMixedBooking.ts";

function client(result: unknown, calls: unknown[]) {
  return { from(table: string) {
    calls.push(table);
    const query = {
      select(fields: string) { calls.push(fields); return query; },
      eq(field: string, value: string) { calls.push([field, value]); return query; },
      async maybeSingle() { return result; },
    };
    return query;
  } } as any;
}

test("checks the tenant booking before reading the restricted snapshot", async () => {
  const calls: unknown[] = [];
  const db = client({ data: { id: "booking" }, error: null }, calls);
  const admin = client({ data: { bundle_snapshot: { version: 2 } }, error: null }, calls);
  assert.equal(await isAuthorizedMixedBookingJob(db, "business", "job", () => admin), true);
  assert.deepEqual(calls, ["bookings", "id", ["business_id", "business"], ["job_id", "job"], "booking_bundle_selections", "bundle_snapshot", ["business_id", "business"], ["booking_id", "booking"]]);
});
test("does not use privileged access without a visible booking", async () => {
  const db = client({ data: null, error: null }, []);
  assert.equal(await isAuthorizedMixedBookingJob(db, "business", "job", () => { throw Error("unexpected"); }), false);
});
test("fails closed when classification is unavailable", async () => {
  const db = client({ data: { id: "booking" }, error: null }, []);
  await assert.rejects(isAuthorizedMixedBookingJob(db, "business", "job", () => null), /could not be verified/);
  const admin = client({ data: null, error: { code: "42501" } }, []);
  await assert.rejects(isAuthorizedMixedBookingJob(db, "business", "job", () => admin), /could not be verified/);
});
