import assert from "node:assert/strict";
import test from "node:test";
import { includeMobileCompletionCharge, mobileCompletionChargeField } from "../lib/mobileJobResponseOptions.ts";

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
