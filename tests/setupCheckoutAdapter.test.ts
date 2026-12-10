import assert from "node:assert/strict";
import test from "node:test";
import { attachSetupFinancialSnapshot } from "../lib/financial/setupCheckoutAdapter.ts";

const quote = { contractVersion: 2 as const, serviceId: "rental_setup_service" as const, selected: true, eligible: true, selectedProducts: [{ inventoryItemId: "table", category: "Tables", quantity: 4, unitRateCents: 300, pricingSource: "category" as const, overrideMode: "inherited" as const }], eligibleEquipmentQuantities: { table: 4 }, rawServiceSubtotalCents: 1200, minimumChargeAdjustmentCents: 300, feeCents: 1500, selectionFingerprint: "fp" };
const rule = { enabled: true, name: "Setup and teardown", description: null, minimumChargeCents: 1500, pricesByCategory: { Tables: 300 }, productOverrides: {} };

test("adapter preserves authoritative checkout totals and adds immutable setup metadata", () => {
  const snapshot = attachSetupFinancialSnapshot({ checkout: { totalCents: 11400, depositCents: 4500, remainingBalanceCents: 6900, snapshot: { calculationId: "tax-1" } }, setupRule: rule, setupQuote: quote });
  assert.equal(snapshot.setupService.feeCents, 1500);
  assert.equal((snapshot.setupService as { invoiceLineAllocations?: unknown[] }).invoiceLineAllocations?.length, 2);
  assert.equal((snapshot as { calculationId?: string }).calculationId, "tax-1");
});

test("adapter rejects inconsistent authoritative payment totals", () => {
  assert.throws(() => attachSetupFinancialSnapshot({ checkout: { totalCents: 100, depositCents: 40, remainingBalanceCents: 50, snapshot: {} }, setupRule: rule, setupQuote: quote }), /does not reconcile/);
});
