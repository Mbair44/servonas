import test from "node:test";
import assert from "node:assert/strict";
import { operationalPaymentIndicator as label, employeeOperationalPaymentState as project } from "../src/operationalPaymentIndicator.ts";

test("employee indicators fail closed across web and native projections", () => {
  const cases = [
    ["fully_paid", "Payment confirmed"],
    ["payment_required_before_delivery", "Payment required before delivery"],
    ["outstanding_balance", "Contact office before completing delivery"],
    ["office_attention_required", "Contact office before completing delivery"],
    ["financial_state_unavailable", "Contact office before completing delivery"],
    ["no_payment_required", "No payment required"],
  ];
  for (const [state, expected] of cases) {
    assert.equal(label(state), expected);
    assert.equal(label(project(state)), expected);
  }
  for (const state of [null, undefined, "paid", "partially_paid", "unpaid", "refunded"])
    assert.equal(label(state), "Contact office before completing delivery");
});
