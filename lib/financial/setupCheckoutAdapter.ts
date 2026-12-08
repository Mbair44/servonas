import type { SetupServiceFinancialContract } from "./setupServiceFinancialContract.ts";
import type { SetupServiceRule, SetupServiceSelectionQuote } from "../rentalSetupService.ts";
import { setupServiceSelectionSnapshot } from "../rentalSetupService.ts";

export type ExistingCheckoutFinancialResult = {
  totalCents: number;
  depositCents: number;
  remainingBalanceCents: number;
  snapshot: Record<string, unknown>;
};

/**
 * Adapter at the existing checkout boundary. The checkout engine remains the
 * owner of rental, delivery, tax and payment totals; this function only adds
 * immutable setup policy metadata and verifies the already-authoritative
 * payment reconciliation.
 */
export function attachSetupFinancialSnapshot(input: {
  checkout: ExistingCheckoutFinancialResult;
  setupRule: SetupServiceRule;
  setupQuote: SetupServiceSelectionQuote;
  setupFinancial?: Pick<SetupServiceFinancialContract, "setup" | "payment" | "immutableSnapshot">;
}) {
  if (!Number.isSafeInteger(input.checkout.totalCents) || input.checkout.totalCents < 0 ||
      !Number.isSafeInteger(input.checkout.depositCents) || input.checkout.depositCents < 0 ||
      !Number.isSafeInteger(input.checkout.remainingBalanceCents) || input.checkout.remainingBalanceCents < 0 ||
      input.checkout.depositCents + input.checkout.remainingBalanceCents !== input.checkout.totalCents) {
    throw new Error("Checkout financial result does not reconcile.");
  }
  const selected = setupServiceSelectionSnapshot(input.setupRule, input.setupQuote);
  const setup = input.setupFinancial ? {
    ...selected,
    financialContractVersion: input.setupFinancial.immutableSnapshot.contractVersion,
    rawSubtotalCents: input.setupFinancial.setup.rawSubtotalCents,
    minimumAdjustmentCents: input.setupFinancial.setup.minimumAdjustmentCents,
    grossCents: input.setupFinancial.setup.grossCents,
    discountCents: input.setupFinancial.setup.discountCents,
    netCents: input.setupFinancial.setup.netCents,
    taxCents: input.setupFinancial.setup.taxCents,
    taxClassification: input.setupFinancial.setup.taxClassification,
    initialPaymentAllocation: input.setupFinancial.payment.initialPaymentAllocation,
    remainingSetupObligationCents: Math.max(0, input.setupFinancial.setup.netCents + input.setupFinancial.setup.taxCents - input.setupFinancial.payment.initialPaymentAllocation.setupCents - input.setupFinancial.payment.initialPaymentAllocation.setupTaxCents),
  } : selected;
  const invoiceLineAllocations = input.setupQuote.selectedProducts.map((line, index) => ({
    id: `rental_setup:${line.inventoryItemId}:${index}`,
    productId: line.inventoryItemId,
    description: line.inventoryItemId,
    quantity: line.quantity,
    unitRateCents: line.unitRateCents,
    grossCents: line.quantity * line.unitRateCents,
    discountCents: 0,
    netCents: line.quantity * line.unitRateCents,
    taxCents: 0,
    complimentary: line.overrideMode === "complimentary",
    originallyPaid: line.overrideMode !== "complimentary" && line.unitRateCents > 0,
  }));
  const minimumAdjustment = input.setupQuote.minimumChargeAdjustmentCents;
  const allocationTotal = invoiceLineAllocations.reduce((sum, line) => sum + line.grossCents, 0) + minimumAdjustment;
  if (allocationTotal !== input.setupQuote.rawServiceSubtotalCents + minimumAdjustment) throw new Error("Setup invoice allocation does not reconcile.");
  return { ...input.checkout.snapshot, setupService: { ...setup, invoiceLineAllocations, minimumAdjustmentCents: minimumAdjustment } };
}
