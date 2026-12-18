import assert from "node:assert/strict";
import test from "node:test";
import { includeMobileCompletionCharge, mobileCompletionChargeField, mobileJobDetailForClient } from "../lib/mobileJobResponseOptions.ts";

test("legacy job requests omit the new field for strict installed clients", () => {
  for (const query of ["", "electrical=1&manifest=1", "completionCharge=0"]) {
    assert.equal(includeMobileCompletionCharge(new URLSearchParams(query)), false);
    assert.deepEqual(mobileCompletionChargeField(false, true), {});
  }
});

test("updated clients explicitly request the completion charge availability", () => {
  assert.equal(includeMobileCompletionCharge(new URLSearchParams("completionCharge=1")), true);
  assert.deepEqual(mobileCompletionChargeField(true, true), { completionChargeAvailable: true });
  assert.deepEqual(mobileCompletionChargeField(true, false), { completionChargeAvailable: false });
});

test("original TestFlight job requests receive only the original fields", () => {
  const data = { job: { id: "job" }, payment: { state: "fully_paid" }, rentalSetup: { required: true } };
  assert.deepEqual(mobileJobDetailForClient(new URLSearchParams(), data), { job: data.job });
  assert.deepEqual(mobileJobDetailForClient(new URLSearchParams("electrical=1&manifest=1"), data), data);
});
