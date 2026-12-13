import test from "node:test";
import assert from "node:assert/strict";
import { calculateSetupServiceFinancialContract, allocateSetupRefund } from "../lib/financial/setupServiceFinancialContract.ts";
import type { SetupServiceSelectionQuote } from "../lib/rentalSetupService.ts";

const quote = (tables = 4, chairs = 24, fee = 2400, minimum = 0): SetupServiceSelectionQuote => ({
  contractVersion: 2, serviceId: "rental_setup_service", selected: true, eligible: true,
  selectedProducts: [
    { inventoryItemId: "table", category: "Tables", quantity: tables, unitRateCents: 300, pricingSource: "category", overrideMode: "inherited" },
    { inventoryItemId: "chair", category: "Chairs", quantity: chairs, unitRateCents: 50, pricingSource: "category", overrideMode: "inherited" },
  ], eligibleEquipmentQuantities: { table: tables, chair: chairs }, rawServiceSubtotalCents: fee - minimum,
  minimumChargeAdjustmentCents: minimum, feeCents: fee, selectionFingerprint: "fixture",
});
const tax = async ({ lines }: { lines: Array<{ id: string; amountCents: number; taxCode: string }> }) => ({
  calculationId: "tax-fixture", lines: lines.map(line => ({ id: line.id, taxCents: Math.round(line.amountCents * 0.1) })),
});

test("discounts setup after applying the minimum and can reduce below it", async () => {
  const result = await calculateSetupServiceFinancialContract({
    businessId: "tenant", setupQuote: quote(4, 0, 1500, 300), rentalSubtotalCents: 9000,
    setupDiscount: { kind: "percentage", value: 1000, eligibleProductIds: ["table"], minimumAdjustmentEligible: true },
    paymentMode: { kind: "zero_deposit" }, taxClassification: { status: "verified_nontaxable" },
  });
  assert.equal(result.setup.rawSubtotalCents, 1200);
  assert.equal(result.setup.grossCents, 1500);
  assert.equal(result.setup.discountCents, 150);
  assert.equal(result.setup.netCents, 1350);
  assert.equal(result.setup.productLines[0].discountCents, 120);
  assert.equal(result.setup.minimumAdjustmentCents - 30, 270);
});

test("product restriction does not discount unrelated setup lines", async () => {
  const result = await calculateSetupServiceFinancialContract({
    businessId: "tenant", setupQuote: quote(), rentalSubtotalCents: 9000,
    setupDiscount: { kind: "fixed", value: 500, eligibleProductIds: ["table"] },
    paymentMode: { kind: "percentage_deposit", percent: 50, eligibleNonSetupBasisCents: 9000 },
    taxClassification: { status: "verified_nontaxable" },
  });
  assert.equal(result.setup.discountCents, 500);
  assert.equal(result.setup.productLines[0].discountCents, 500);
  assert.equal(result.setup.productLines[1].discountCents, 0);
  assert.equal(result.payment.initialPaymentCents, 4500);
  assert.equal(result.payment.remainingBalanceCents, 6400);
});

test("rental minimum excludes setup and minimum adjustment", async () => {
  const result = await calculateSetupServiceFinancialContract({
    businessId: "tenant", setupQuote: quote(4, 0, 1500, 300), rentalSubtotalCents: 6000,
    rentalMinimumCents: 7500, paymentMode: { kind: "zero_deposit" }, taxClassification: { status: "verified_nontaxable" },
  });
  assert.equal(result.rental.satisfiesMinimum, false);
  assert.equal(result.totalCents, 7500);
});

test("percentage, fixed, full, zero and installment payment modes reconcile", async () => {
  const input = { businessId: "tenant", setupQuote: quote(), rentalSubtotalCents: 9000, taxClassification: { status: "verified_nontaxable" } as const };
  const percentage = await calculateSetupServiceFinancialContract({ ...input, paymentMode: { kind: "percentage_deposit", percent: 50, eligibleNonSetupBasisCents: 9000 } });
  assert.deepEqual([percentage.totalCents, percentage.payment.initialPaymentCents, percentage.payment.remainingBalanceCents], [11400, 4500, 6900]);
  const fixed = await calculateSetupServiceFinancialContract({ ...input, paymentMode: { kind: "fixed_deposit", amountCents: 10000 } });
  assert.deepEqual([fixed.payment.initialPaymentCents, fixed.payment.initialPaymentAllocation], [10000, { nonSetupCents: 9000, setupCents: 1000, setupTaxCents: 0 }]);
  const full = await calculateSetupServiceFinancialContract({ ...input, paymentMode: { kind: "full_payment" } });
  assert.equal(full.payment.remainingBalanceCents, 0);
  const zero = await calculateSetupServiceFinancialContract({ ...input, paymentMode: { kind: "zero_deposit" } });
  assert.equal(zero.payment.initialPaymentCents, 0);
  const installments = await calculateSetupServiceFinancialContract({ ...input, paymentMode: { kind: "installments", existingNonSetupInstallmentsCents: [3000, 3000] } });
  assert.deepEqual(installments.payment.scheduledPaymentsCents, [3000, 3000, 5400]);
});

test("tax classification fails closed and verified tax is persisted", async () => {
  await assert.rejects(calculateSetupServiceFinancialContract({ businessId: "tenant", setupQuote: quote(), rentalSubtotalCents: 9000, paymentMode: { kind: "zero_deposit" }, taxClassification: { status: "missing" } }), /not verified/);
  const result = await calculateSetupServiceFinancialContract({ businessId: "tenant", setupQuote: quote(), rentalSubtotalCents: 9000, paymentMode: { kind: "zero_deposit" }, taxClassification: { status: "verified_taxable", taxCode: "txcd_service" }, taxProvider: tax });
  assert.equal(result.setup.taxCents, 240);
  assert.equal(result.setup.taxProviderCalculationId, "tax-fixture");
  assert.equal(result.immutableSnapshot.setupTaxCents, 240);
});

test("accepted snapshots support deterministic refund allocation and platform caps", async () => {
  const result = await calculateSetupServiceFinancialContract({ businessId: "tenant", setupQuote: quote(), rentalSubtotalCents: 9000, paymentMode: { kind: "zero_deposit" }, taxClassification: { status: "verified_nontaxable" }, platformFee: { eligible: true, amountCents: 100, capCents: 250 } });
  assert.equal(allocateSetupRefund(1140, result).totalCents, 1140);
  await assert.rejects(calculateSetupServiceFinancialContract({ businessId: "tenant", setupQuote: quote(), rentalSubtotalCents: 9000, paymentMode: { kind: "zero_deposit" }, taxClassification: { status: "verified_nontaxable" }, platformFee: { eligible: true, amountCents: 300, capCents: 250 } }), /cap/);
});

