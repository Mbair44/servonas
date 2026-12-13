import test from "node:test";
import assert from "node:assert/strict";
import { normalizeOperationalPaymentSummary } from "../lib/financial/operationalPaymentSummary";

test("missing payment summary fails closed", () => {
  assert.equal(normalizeOperationalPaymentSummary(null).paymentState, "financial_state_unavailable");
  assert.equal(normalizeOperationalPaymentSummary(null).collectionAuthorized, false);
});

test("unknown payment state cannot become payment confirmed", () => {
  const summary = normalizeOperationalPaymentSummary({ payment_state: "confirmed" });
  assert.equal(summary.paymentState, "financial_state_unavailable");
});

test("collection authorization is independent from payment state", () => {
  const summary = normalizeOperationalPaymentSummary({ payment_state: "outstanding_balance", collection_authorized: false, authorized_amount_cents: 1000 });
  assert.equal(summary.paymentState, "outstanding_balance");
  assert.equal(summary.collectionAuthorized, false);
  assert.equal(summary.authorizedAmountCents, 1000);
});
