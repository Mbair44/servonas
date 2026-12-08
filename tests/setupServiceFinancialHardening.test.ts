import assert from "node:assert/strict";
import test from "node:test";
import { allocateSetupAdjustment, allocateSetupToExistingInstallments } from "../lib/financial/setupServiceFinancialContract.ts";

test("setup removal refunds only collected setup principal and tax", () => {
  const adjustment = allocateSetupAdjustment({
    kind: "setup_removal",
    requestedSetupCents: 2400,
    requestedSetupTaxCents: 120,
    collectedSetupCents: 1000,
    collectedSetupTaxCents: 50,
    idempotencyKey: "amendment-1",
  });
  assert.deepEqual(adjustment, {
    kind: "setup_removal",
    idempotencyKey: "amendment-1",
    refundCents: 1050,
    setupRefundCents: 1000,
    setupTaxRefundCents: 50,
    unpaidSetupReductionCents: 1400,
    unpaidSetupTaxReductionCents: 70,
  });
});

test("repeated adjustment cannot refund an already refunded amount", () => {
  const adjustment = allocateSetupAdjustment({
    kind: "setup_change",
    requestedSetupCents: 1000,
    requestedSetupTaxCents: 100,
    collectedSetupCents: 1000,
    collectedSetupTaxCents: 100,
    previouslyRefundedSetupCents: 1000,
    previouslyRefundedSetupTaxCents: 100,
    idempotencyKey: "amendment-2",
  });
  assert.equal(adjustment.refundCents, 0);
  assert.equal(adjustment.unpaidSetupReductionCents, 1000);
});

test("installment identity and dates are preserved while setup is added to final payment", () => {
  const result = allocateSetupToExistingInstallments({
    installments: [
      { id: "p1", dueAt: "2027-01-01", amountCents: 3000 },
      { id: "p2", dueAt: "2027-02-01", amountCents: 3000 },
      { id: "p3", dueAt: "2027-03-01", amountCents: 3000 },
    ],
    setupCents: 2400,
    setupTaxCents: 120,
  });
  assert.deepEqual(result, [
    { id: "p1", dueAt: "2027-01-01", amountCents: 3000 },
    { id: "p2", dueAt: "2027-02-01", amountCents: 3000 },
    { id: "p3", dueAt: "2027-03-01", amountCents: 5520 },
  ]);
});

test("targeted adjustment rejects missing idempotency", () => {
  assert.throws(() => allocateSetupAdjustment({
    kind: "setup_addition",
    requestedSetupCents: 1,
    requestedSetupTaxCents: 0,
    collectedSetupCents: 0,
    collectedSetupTaxCents: 0,
    idempotencyKey: "",
  }), /idempotency/);
});
