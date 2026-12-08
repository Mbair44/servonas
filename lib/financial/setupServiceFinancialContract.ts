import type { SetupServiceSelectionQuote } from "../rentalSetupService.ts";

export const SETUP_SERVICE_FINANCIAL_CONTRACT_VERSION = 1;

export type SetupServiceTaxClassification =
  | { status: "verified_taxable"; taxCode: string }
  | { status: "verified_nontaxable"; taxCode?: string | null }
  | { status: "missing" | "unverified"; taxCode?: string | null };

export type SetupServiceTaxProvider = (input: {
  businessId: string;
  lines: Array<{ id: string; amountCents: number; taxCode: string }>;
}) => Promise<{ calculationId: string; lines: Array<{ id: string; taxCents: number; metadata?: unknown }> }>;

export type SetupServicePaymentMode =
  | { kind: "percentage_deposit"; percent: number; eligibleNonSetupBasisCents: number }
  | { kind: "fixed_deposit"; amountCents: number }
  | { kind: "full_payment" }
  | { kind: "zero_deposit" }
  | { kind: "installments"; existingNonSetupInstallmentsCents: number[] };

export type SetupServiceInstallment = {
  id: string;
  dueAt: string;
  amountCents: number;
};

export type SetupServiceAdjustmentKind = "setup_addition" | "setup_removal" | "setup_change" | "general_refund";

type MoneyLine = { id: string; amountCents: number };

export type SetupServiceFinancialContractInput = {
  businessId: string;
  setupQuote: SetupServiceSelectionQuote;
  rentalSubtotalCents: number;
  rentalDiscountCents?: number;
  deliveryCents?: number;
  otherNonSetupCents?: number;
  nonSetupTaxCents?: number;
  setupDiscount?: {
    kind: "fixed" | "percentage";
    value: number;
    eligibleProductIds: readonly string[];
    minimumAdjustmentEligible?: boolean;
  };
  rentalMinimumCents?: number;
  paymentMode: SetupServicePaymentMode;
  taxClassification: SetupServiceTaxClassification;
  taxProvider?: SetupServiceTaxProvider;
  platformFee?: { eligible: boolean; amountCents: number; capCents?: number; paymentAllocation?: unknown };
};

export type SetupServiceFinancialContract = {
  version: typeof SETUP_SERVICE_FINANCIAL_CONTRACT_VERSION;
  calculationVersion: string;
  businessId: string;
  rental: { grossCents: number; discountCents: number; netCents: number; satisfiesMinimum: boolean };
  setup: {
    productLines: Array<MoneyLine & { quantity: number; unitRateCents: number; discountCents: number; netCents: number; originallyPaid: boolean }>;
    rawSubtotalCents: number;
    minimumAdjustmentCents: number;
    grossCents: number;
    discountCents: number;
    netCents: number;
    taxCents: number;
    taxClassification: SetupServiceTaxClassification;
    taxProviderCalculationId: string | null;
  };
  nonSetup: { subtotalCents: number; taxCents: number; totalCents: number };
  totalCents: number;
  payment: {
    mode: SetupServicePaymentMode["kind"];
    initialPaymentCents: number;
    initialPaymentAllocation: { nonSetupCents: number; setupCents: number; setupTaxCents: number };
    remainingBalanceCents: number;
    scheduledPaymentsCents: number[];
  };
  platformFee: { eligible: boolean; amountCents: number; capCents: number | null; allocation: unknown };
  immutableSnapshot: {
    contractVersion: typeof SETUP_SERVICE_FINANCIAL_CONTRACT_VERSION;
    setupQuote: SetupServiceSelectionQuote;
    setupDiscountCents: number;
    setupTaxCents: number;
    paymentMode: SetupServicePaymentMode;
    initialPaymentAllocation: SetupServiceFinancialContract["payment"]["initialPaymentAllocation"];
    scheduledPaymentsCents: number[];
    platformFee: SetupServiceFinancialContract["platformFee"];
  };
};

const int = (name: string, value: number) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${name}.`);
  return value;
};

function splitProportionally(amount: number, bases: number[]): number[] {
  int("allocation amount", amount);
  bases.forEach((base) => int("allocation basis", base));
  const total = bases.reduce((sum, base) => sum + base, 0);
  if (!total) return bases.map(() => 0);
  let allocated = 0;
  return bases.map((base, index) => {
    const next = index === bases.length - 1 ? amount : Math.floor(amount * base / total);
    allocated += next;
    return next;
  }).map((value, index) => index === bases.length - 1 ? value + amount - allocated : value);
}

function discountAmount(kind: "fixed" | "percentage", value: number, eligibleCents: number) {
  int("discount value", value);
  int("eligible setup amount", eligibleCents);
  if (kind === "percentage") {
    if (value > 10000) throw new Error("Setup discount percentage is invalid.");
    return Math.min(eligibleCents, Math.round(eligibleCents * value / 10000));
  }
  return Math.min(eligibleCents, value);
}

function paymentAllocation(mode: SetupServicePaymentMode, total: number, nonSetup: number, setup: number, setupTax: number) {
  const setupTotal = setup + setupTax;
  if (mode.kind === "percentage_deposit") {
    int("deposit percentage", mode.percent);
    if (mode.percent > 100) throw new Error("Deposit percentage is invalid.");
    int("eligible deposit basis", mode.eligibleNonSetupBasisCents);
    const initial = Math.min(total, Math.round(mode.eligibleNonSetupBasisCents * mode.percent / 100));
    return { initial, allocation: { nonSetupCents: Math.min(initial, nonSetup), setupCents: 0, setupTaxCents: 0 }, scheduled: [] };
  }
  if (mode.kind === "fixed_deposit") {
    const initial = Math.min(total, mode.amountCents);
    const nonSetupPaid = Math.min(initial, nonSetup);
    const setupPaid = Math.min(Math.max(0, initial - nonSetupPaid), setup);
    const taxPaid = Math.min(Math.max(0, initial - nonSetupPaid - setupPaid), setupTax);
    return { initial, allocation: { nonSetupCents: nonSetupPaid, setupCents: setupPaid, setupTaxCents: taxPaid }, scheduled: [] };
  }
  if (mode.kind === "full_payment") return { initial: total, allocation: { nonSetupCents: nonSetup, setupCents: setup, setupTaxCents: setupTax }, scheduled: [] };
  if (mode.kind === "zero_deposit") return { initial: 0, allocation: { nonSetupCents: 0, setupCents: 0, setupTaxCents: 0 }, scheduled: [] };
  const existing = mode.existingNonSetupInstallmentsCents.map((value) => int("installment", value));
  const existingTotal = existing.reduce((sum, value) => sum + value, 0);
  if (existingTotal > nonSetup) throw new Error("Installments exceed the non-setup balance.");
  const schedule = [...existing, nonSetup - existingTotal + setupTotal];
  return { initial: schedule[0] ?? 0, allocation: { nonSetupCents: schedule[0] ?? 0, setupCents: 0, setupTaxCents: 0 }, scheduled: schedule };
}

export async function calculateSetupServiceFinancialContract(input: SetupServiceFinancialContractInput): Promise<SetupServiceFinancialContract> {
  const rentalGross = int("rental subtotal", input.rentalSubtotalCents);
  const rentalDiscount = Math.min(rentalGross, int("rental discount", input.rentalDiscountCents ?? 0));
  const rentalNet = rentalGross - rentalDiscount;
  const delivery = int("delivery", input.deliveryCents ?? 0);
  const other = int("other non-setup amount", input.otherNonSetupCents ?? 0);
  const nonSetupTax = int("non-setup tax", input.nonSetupTaxCents ?? 0);
  const selected = input.setupQuote.selectedProducts;
  const selectedIds = new Set(input.setupDiscount?.eligibleProductIds ?? selected.map((line) => line.inventoryItemId));
  const eligibleLines = selected.filter((line) => selectedIds.has(line.inventoryItemId));
  const eligibleProductAmount = eligibleLines.reduce((sum, line) => sum + line.quantity * line.unitRateCents, 0);
  const grossSetup = int("gross setup", input.setupQuote.feeCents);
  const minimum = int("minimum adjustment", input.setupQuote.minimumChargeAdjustmentCents);
  const discount = input.setupDiscount
    ? discountAmount(input.setupDiscount.kind, input.setupDiscount.value, eligibleProductAmount + (input.setupDiscount.minimumAdjustmentEligible === false ? 0 : minimum))
    : 0;
  const eligibleBases = eligibleLines.map((line) => line.quantity * line.unitRateCents);
  const discountAllocation = splitProportionally(discount, [...eligibleBases, input.setupDiscount?.minimumAdjustmentEligible === false ? 0 : minimum]);
  const productDiscounts = discountAllocation.slice(0, eligibleLines.length);
  const minimumDiscount = discountAllocation[eligibleLines.length] ?? 0;
  const netSetup = grossSetup - discount;
  let setupTax = 0;
  let taxCalculationId: string | null = null;
  if (input.taxClassification.status === "missing" || input.taxClassification.status === "unverified") throw new Error("Setup service tax classification is not verified.");
  if (input.taxClassification.status === "verified_taxable") {
    if (!input.taxProvider) throw new Error("A verified setup tax provider is required.");
    const tax = await input.taxProvider({ businessId: input.businessId, lines: [{ id: "rental_setup_service", amountCents: netSetup, taxCode: input.taxClassification.taxCode }] });
    if (!tax.calculationId || tax.lines.length !== 1 || tax.lines[0].id !== "rental_setup_service") throw new Error("Setup tax response is incomplete.");
    setupTax = int("setup tax", tax.lines[0].taxCents);
    taxCalculationId = tax.calculationId;
  }
  const nonSetupTotal = rentalNet + delivery + other + nonSetupTax;
  const total = nonSetupTotal + netSetup + setupTax;
  const payment = paymentAllocation(input.paymentMode, total, nonSetupTotal, netSetup, setupTax);
  const scheduledTotal = payment.scheduled.length ? payment.scheduled.reduce((sum, value) => sum + value, 0) : payment.initial + (total - payment.initial);
  if (scheduledTotal !== total) throw new Error("Payment schedule does not reconcile to the accepted total.");
  const cap = input.platformFee?.capCents === undefined ? null : int("platform fee cap", input.platformFee.capCents);
  const fee = input.platformFee ? int("platform fee", input.platformFee.amountCents) : 0;
  if (cap !== null && fee > cap) throw new Error("Platform fee exceeds its configured cap.");
  const platformFee = { eligible: Boolean(input.platformFee?.eligible), amountCents: fee, capCents: cap, allocation: input.platformFee?.paymentAllocation ?? null };
  const productLines = selected.map((line) => ({ id: line.inventoryItemId, amountCents: line.quantity * line.unitRateCents, quantity: line.quantity, unitRateCents: line.unitRateCents, discountCents: selectedIds.has(line.inventoryItemId) ? productDiscounts[eligibleLines.indexOf(line)] ?? 0 : 0, netCents: line.quantity * line.unitRateCents - (selectedIds.has(line.inventoryItemId) ? productDiscounts[eligibleLines.indexOf(line)] ?? 0 : 0), originallyPaid: line.unitRateCents > 0 }));
  const result = {
    version: SETUP_SERVICE_FINANCIAL_CONTRACT_VERSION,
    calculationVersion: "setup-service-financial-v1",
    businessId: input.businessId,
    rental: { grossCents: rentalGross, discountCents: rentalDiscount, netCents: rentalNet, satisfiesMinimum: input.rentalMinimumCents === undefined ? true : rentalGross >= int("rental minimum", input.rentalMinimumCents) },
    setup: { productLines, rawSubtotalCents: input.setupQuote.rawServiceSubtotalCents, minimumAdjustmentCents: minimum, grossCents: grossSetup, discountCents: discount, netCents: netSetup, taxCents: setupTax, taxClassification: input.taxClassification, taxProviderCalculationId: taxCalculationId },
    nonSetup: { subtotalCents: rentalNet + delivery + other, taxCents: nonSetupTax, totalCents: nonSetupTotal },
    totalCents: total,
    payment: { mode: input.paymentMode.kind, initialPaymentCents: payment.initial, initialPaymentAllocation: payment.allocation, remainingBalanceCents: total - payment.initial, scheduledPaymentsCents: payment.scheduled },
    platformFee,
    immutableSnapshot: { contractVersion: SETUP_SERVICE_FINANCIAL_CONTRACT_VERSION, setupQuote: structuredClone(input.setupQuote), setupDiscountCents: discount, setupTaxCents: setupTax, paymentMode: structuredClone(input.paymentMode), initialPaymentAllocation: payment.allocation, scheduledPaymentsCents: [...payment.scheduled], platformFee },
  } satisfies SetupServiceFinancialContract;
  if (result.setup.productLines.reduce((sum, line) => sum + line.netCents, 0) + Math.max(0, minimum - minimumDiscount) !== netSetup) throw new Error("Setup line allocation does not reconcile.");
  return result;
}

export function allocateSetupRefund(refundCents: number, accepted: SetupServiceFinancialContract) {
  int("refund", refundCents);
  if (refundCents > accepted.totalCents) throw new Error("Refund exceeds accepted total.");
  const bases = [accepted.nonSetup.totalCents, accepted.setup.netCents, accepted.setup.taxCents];
  const [nonSetupCents, setupCents, setupTaxCents] = splitProportionally(refundCents, bases);
  return { nonSetupCents, setupCents, setupTaxCents, totalCents: refundCents };
}

/**
 * Allocates a setup-only adjustment against an accepted snapshot.  The caller
 * supplies collected amounts from the immutable payment ledger; current setup
 * settings are deliberately not consulted.
 */
export function allocateSetupAdjustment(input: {
  kind: Exclude<SetupServiceAdjustmentKind, "general_refund">;
  requestedSetupCents: number;
  requestedSetupTaxCents: number;
  collectedSetupCents: number;
  collectedSetupTaxCents: number;
  previouslyRefundedSetupCents?: number;
  previouslyRefundedSetupTaxCents?: number;
  idempotencyKey: string;
}) {
  int("requested setup adjustment", input.requestedSetupCents);
  int("requested setup tax adjustment", input.requestedSetupTaxCents);
  int("collected setup", input.collectedSetupCents);
  int("collected setup tax", input.collectedSetupTaxCents);
  int("previously refunded setup", input.previouslyRefundedSetupCents ?? 0);
  int("previously refunded setup tax", input.previouslyRefundedSetupTaxCents ?? 0);
  if (!input.idempotencyKey.trim()) throw new Error("An adjustment idempotency key is required.");
  const refundableSetup = Math.max(0, input.collectedSetupCents - (input.previouslyRefundedSetupCents ?? 0));
  const refundableTax = Math.max(0, input.collectedSetupTaxCents - (input.previouslyRefundedSetupTaxCents ?? 0));
  const setupRefundCents = Math.min(input.requestedSetupCents, refundableSetup);
  const setupTaxRefundCents = Math.min(input.requestedSetupTaxCents, refundableTax);
  return {
    kind: input.kind,
    idempotencyKey: input.idempotencyKey,
    refundCents: setupRefundCents + setupTaxRefundCents,
    setupRefundCents,
    setupTaxRefundCents,
    unpaidSetupReductionCents: input.requestedSetupCents - setupRefundCents,
    unpaidSetupTaxReductionCents: input.requestedSetupTaxCents - setupTaxRefundCents,
  };
}

/** Adds setup principal and tax to the final existing installment only. */
export function allocateSetupToExistingInstallments(input: {
  installments: readonly SetupServiceInstallment[];
  setupCents: number;
  setupTaxCents: number;
}) {
  int("setup installment amount", input.setupCents);
  int("setup installment tax", input.setupTaxCents);
  if (!input.installments.length) throw new Error("At least one existing installment is required.");
  const installments = input.installments.map((installment) => ({
    ...installment,
    amountCents: int("installment amount", installment.amountCents),
  }));
  const last = installments.length - 1;
  return installments.map((installment, index) => index === last
    ? { ...installment, amountCents: installment.amountCents + input.setupCents + input.setupTaxCents }
    : installment);
}
