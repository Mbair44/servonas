import assert from "node:assert/strict";
import test from "node:test";
import { formatRentalOperationDateTime } from "../lib/rentalOperationDateTime.ts";

test("rental operation formatter constructs and formats Phoenix time safely", () => {
  const formatted = formatRentalOperationDateTime("2026-07-01T19:00:00.000Z", "America/Phoenix");
  assert.match(formatted ?? "", /July 1, 2026/);
  assert.match(formatted ?? "", /12:00 PM/);
  assert.match(formatted ?? "", /MST/);
});

test("missing and invalid timezones fall back safely", () => {
  assert.match(formatRentalOperationDateTime("2026-01-01T12:00:00.000Z") ?? "", /UTC/);
  assert.match(formatRentalOperationDateTime("2026-01-01T12:00:00.000Z", "not/a-timezone") ?? "", /UTC/);
  assert.equal(formatRentalOperationDateTime(null, "America/Phoenix"), null);
  assert.equal(formatRentalOperationDateTime("not-a-timestamp", "America/Phoenix"), null);
});
