import { createHash } from "node:crypto";

export type Money = number;
export type TaxMode = "inclusive" | "exclusive";
export type LineKind = "rental" | "package" | "package_component" | "delivery" | "setup" | "teardown" | "discount";

export class FinancialCalculationError extends Error {
  constructor(public readonly code: "invalid_input" | "unreconciled_ledger" | "manual_review_required" | "stale_quote" | "tax_snapshot_invalid", message: string) {
    super(message);
    this.name = "FinancialCalculationError";
  }
}

export type QuoteLine = {
  lineId: string;
  kind: LineKind;
  productId: string;
  quantity: number;
  unitAmountCents: Money;
  taxable: boolean;
  taxCode: string | null;
  allocationWeight?: number;
  chargeable?: boolean;
  parentLineId?: string | null;
};

export type DiscountInput = {
  amountCents: Money;
  eligibleLineIds: string[];
  weights?: Record<string, number>;
  reason?: string;
};

export type TaxSnapshot = {
  provider: string;
  calculationId: string;
  inputFingerprint: string;
  calculatedAt: string;
  expiresAt: string;
  mode: TaxMode;
  lines: Array<{ lineId: string; taxableBaseCents: Money; taxCents: Money; inclusiveTotalCents?: Money }>;
};

export type LedgerEntry = {
  identity: string;
  bookingId: string;
  currency: string;
  status: "succeeded" | "refunded" | "failed" | "pending";
  kind: "payment" | "refund";
  amountCents: Money;
  originalPaymentIdentity?: string;
  applied: boolean;
};

export type FinancialLedgerSnapshot = {
  bookingId: string;
  currency: string;
  entries: LedgerEntry[];
  unappliedFundsCents: Money;
  previouslyRefunded: boolean;
};

export type QuoteInput = {
  businessId: string;
  bookingId: string;
  amendmentId: string;
  amendmentRevision: number;
  bookingRevisionFingerprint: string;
  currency: string;
  lines: QuoteLine[];
  discounts?: DiscountInput[];
  tax: TaxSnapshot;
  ledger: FinancialLedgerSnapshot;
  issuedAt: string;
  authoritativeRevisionVerified?: boolean;
};

export type DiscountAllocationResult = { discount: DiscountInput; allocations: Record<string, Money> };
export type FinancialQuoteCandidate = {
  actionable: false;
  businessId: string;
  bookingId: string;
  amendmentId: string;
  amendmentRevision: number;
  currency: string;
  lines: Array<QuoteLine & { subtotalCents: Money; discountCents: Money; totalCents: Money }>;
  tax: TaxSnapshot;
  subtotalCents: Money;
  taxCents: Money;
  grandTotalCents: Money;
  netAppliedPaidCents: Money;
  unappliedFundsCents: Money;
  outstandingBalanceCents: Money;
  overpaymentCents: Money;
  expiresAt: string;
  bookingRevisionFingerprint: string;
  financialFingerprint: string;
  manualReviewRequired: boolean;
};

const assertInt = (value: unknown, label: string, min = 0) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) throw new FinancialCalculationError("invalid_input", `${label} must be a safe integer >= ${min}.`);
};
const sorted = <T extends { lineId: string; kind: string; productId: string }>(values: T[]) => [...values].sort((a, b) => `${a.kind}:${a.productId}:${a.lineId}`.localeCompare(`${b.kind}:${b.productId}:${b.lineId}`));

export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, canonicalize(child)]));
  return value;
}
export function canonicalJson(value: unknown): string { return JSON.stringify(canonicalize(value)); }
export function fingerprintFinancialState(value: unknown): string { return createHash("sha256").update(canonicalJson(value)).digest("hex"); }

function validateLines(lines: QuoteLine[]) {
  if (!lines.length) throw new FinancialCalculationError("invalid_input", "At least one quote line is required.");
  const ids = new Set<string>();
  for (const line of lines) {
    if (ids.has(line.lineId)) throw new FinancialCalculationError("invalid_input", "Duplicate quote line identity.");
    ids.add(line.lineId); assertInt(line.quantity, "quantity", 1); assertInt(line.unitAmountCents, "unit amount");
    if (line.kind === "package" && line.chargeable !== false && lines.some(child => child.parentLineId === line.lineId && child.chargeable !== false)) throw new FinancialCalculationError("invalid_input", "Package parent and components cannot both be chargeable.");
  }
}

export function allocateDiscountCents(lines: QuoteLine[], discount: DiscountInput): DiscountAllocationResult {
  assertInt(discount.amountCents, "discount amount");
  const eligible = sorted(lines.filter(line => discount.eligibleLineIds.includes(line.lineId) && line.chargeable !== false));
  if (!eligible.length && discount.amountCents > 0) throw new FinancialCalculationError("invalid_input", "Discount has no eligible lines.");
  const weights = eligible.map(line => discount.weights?.[line.lineId] ?? line.allocationWeight ?? line.quantity * line.unitAmountCents);
  if (weights.some(weight => typeof weight !== "number" || !Number.isSafeInteger(weight) || weight <= 0)) throw new FinancialCalculationError("invalid_input", "Discount weights must be positive safe integers.");
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= 0) throw new FinancialCalculationError("invalid_input", "Discount weight total must be positive.");
  const capacity = eligible.reduce((sum, line) => sum + line.quantity * line.unitAmountCents, 0);
  if (discount.amountCents > capacity) throw new FinancialCalculationError("invalid_input", "Discount exceeds eligible chargeable amount.");
  const floors = weights.map(weight => Math.floor(discount.amountCents * weight / totalWeight));
  let remainder = discount.amountCents - floors.reduce((sum, amount) => sum + amount, 0);
  const allocations: Record<string, number> = {};
  eligible.forEach((line, index) => { allocations[line.lineId] = floors[index] + (remainder-- > 0 ? 1 : 0); });
  if (Object.values(allocations).some((amount, index) => amount > eligible[index].quantity * eligible[index].unitAmountCents)) throw new FinancialCalculationError("invalid_input", "Discount makes an eligible line negative.");
  return { discount, allocations };
}

function reconcileLedger(snapshot: FinancialLedgerSnapshot) {
  if (snapshot.unappliedFundsCents < 0) throw new FinancialCalculationError("unreconciled_ledger", "Unapplied funds cannot be negative.");
  const identities = new Set<string>(); const payments = new Map<string, number>(); let paid = 0; let refunded = 0;
  for (const entry of snapshot.entries) {
    if (entry.bookingId !== snapshot.bookingId || entry.currency !== snapshot.currency) throw new FinancialCalculationError("unreconciled_ledger", "Ledger entry identity or currency mismatch.");
    assertInt(entry.amountCents, "ledger amount", 1);
    if (identities.has(entry.identity)) throw new FinancialCalculationError("unreconciled_ledger", "Duplicate ledger identity.");
    identities.add(entry.identity);
    if (entry.kind === "payment" && entry.status === "succeeded") { if (payments.has(entry.identity)) throw new FinancialCalculationError("unreconciled_ledger", "Duplicate payment identity."); payments.set(entry.identity, entry.amountCents); if (entry.applied) paid += entry.amountCents; }
  }
  for (const entry of snapshot.entries) {
    if (entry.kind === "refund" && entry.status === "succeeded") {
      if (!entry.originalPaymentIdentity || !payments.has(entry.originalPaymentIdentity)) throw new FinancialCalculationError("unreconciled_ledger", "Refund is not linked to a successful payment.");
      if (entry.amountCents > (payments.get(entry.originalPaymentIdentity) ?? 0)) throw new FinancialCalculationError("unreconciled_ledger", "Refund exceeds its original payment.");
      refunded += entry.amountCents;
    }
  }
  if (refunded > paid) throw new FinancialCalculationError("unreconciled_ledger", "Refunds exceed successful applied payments.");
  return { netAppliedPaidCents: paid - refunded, manualReviewRequired: snapshot.previouslyRefunded };
}

function validateTax(tax: TaxSnapshot, lines: QuoteLine[], now: number) {
  if (!tax.provider || !tax.calculationId || !tax.inputFingerprint || Number.isNaN(Date.parse(tax.expiresAt)) || Date.parse(tax.expiresAt) <= now) throw new FinancialCalculationError("tax_snapshot_invalid", "Tax snapshot is missing, invalid or expired.");
  const lineIds = new Set(lines.map(line => line.lineId)); const seen = new Set<string>(); let taxTotal = 0;
  for (const result of tax.lines) { if (!lineIds.has(result.lineId) || seen.has(result.lineId)) throw new FinancialCalculationError("tax_snapshot_invalid", "Tax allocation is missing or duplicated."); seen.add(result.lineId); assertInt(result.taxableBaseCents, "taxable base"); assertInt(result.taxCents, "tax amount"); taxTotal += result.taxCents; }
  if (tax.lines.some(result => !lineIds.has(result.lineId))) throw new FinancialCalculationError("tax_snapshot_invalid", "Tax allocation references an unknown line.");
  return taxTotal;
}

export function calculateFinancialQuote(input: QuoteInput): FinancialQuoteCandidate {
  if (!/^[A-Z]{3}$/.test(input.currency) || input.ledger.currency !== input.currency) throw new FinancialCalculationError("invalid_input", "Currency mismatch.");
  if (!Number.isSafeInteger(input.amendmentRevision) || input.amendmentRevision < 1 || !input.bookingRevisionFingerprint) throw new FinancialCalculationError("invalid_input", "Amendment revision identity is incomplete.");
  validateLines(input.lines);
  const issued = Date.parse(input.issuedAt); if (Number.isNaN(issued)) throw new FinancialCalculationError("invalid_input", "Issue time is invalid.");
  const taxTotal = validateTax(input.tax, input.lines, issued);
  const allocations = (input.discounts ?? []).map(discount => allocateDiscountCents(input.lines, discount).allocations);
  const lines = sorted(input.lines).map(line => {
    const subtotal = line.chargeable === false ? 0 : line.quantity * line.unitAmountCents;
    const discount = allocations.reduce((sum, allocation) => sum + (allocation[line.lineId] ?? 0), 0);
    if (discount > subtotal) throw new FinancialCalculationError("invalid_input", "Discount makes a line negative.");
    return { ...line, subtotalCents: subtotal, discountCents: discount, totalCents: subtotal - discount };
  });
  const subtotalCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
  const grandTotalCents = input.tax.mode === "inclusive" ? subtotalCents : subtotalCents + taxTotal;
  const ledger = reconcileLedger(input.ledger);
  const expiresAt = new Date(Math.min(issued + 15 * 60_000, Date.parse(input.tax.expiresAt))).toISOString();
  const base = { businessId: input.businessId, bookingId: input.bookingId, amendmentId: input.amendmentId, amendmentRevision: input.amendmentRevision, currency: input.currency, lines, tax: input.tax, subtotalCents, taxCents: taxTotal, grandTotalCents, netAppliedPaidCents: ledger.netAppliedPaidCents, unappliedFundsCents: input.ledger.unappliedFundsCents, outstandingBalanceCents: Math.max(grandTotalCents - ledger.netAppliedPaidCents, 0), overpaymentCents: Math.max(ledger.netAppliedPaidCents - grandTotalCents, 0), expiresAt, bookingRevisionFingerprint: input.bookingRevisionFingerprint };
  return { actionable: false, ...base, financialFingerprint: fingerprintFinancialState(base), manualReviewRequired: ledger.manualReviewRequired };
}

export function assertQuoteFresh(quote: FinancialQuoteCandidate, current: { bookingRevisionFingerprint: string; now: string; taxInputFingerprint: string }) {
  if (quote.bookingRevisionFingerprint !== current.bookingRevisionFingerprint || quote.tax.inputFingerprint !== current.taxInputFingerprint) throw new FinancialCalculationError("stale_quote", "Supplied quote state is stale.");
  if (Date.parse(current.now) >= Date.parse(quote.expiresAt)) throw new FinancialCalculationError("stale_quote", "Quote has expired.");
}
