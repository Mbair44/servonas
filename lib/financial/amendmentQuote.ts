import { createHash } from "node:crypto";

export type Money = number;
export type TaxMode = "inclusive" | "exclusive";
export type LineKind = "rental" | "package" | "package_component" | "delivery" | "setup" | "teardown" | "discount";
export class FinancialCalculationError extends Error { constructor(public readonly code: "invalid_input" | "unreconciled_ledger" | "stale_quote" | "tax_snapshot_invalid", message: string) { super(message); this.name = "FinancialCalculationError"; } }
export type QuoteLine = { lineId: string; kind: LineKind; productId: string; quantity: Money; unitAmountCents: Money; taxable: boolean; taxCode: string | null; allocationWeight?: Money; chargeable?: boolean; parentLineId?: string | null };
export type DiscountInput = { discountId: string; amountCents: Money; eligibleLineIds: string[]; weights?: Record<string, Money>; reason?: string };
export type TaxSnapshot = { provider: string; calculationId: string; inputFingerprint: string; calculatedAt: string; expiresAt: string; mode: TaxMode; lines: Array<{ lineId: string; taxableBaseCents: Money; taxCents: Money; inclusiveTotalCents?: Money }> };
export type LedgerEntry = { identity: string; bookingId: string; currency: string; status: "succeeded" | "refunded" | "failed" | "pending"; kind: "payment" | "refund"; amountCents: Money; originalPaymentIdentity?: string; applied: boolean };
export type FinancialLedgerSnapshot = { bookingId: string; currency: string; entries: LedgerEntry[]; unappliedFundsCents: Money; snapshotComplete: boolean; previouslyRefunded?: boolean };
export type QuoteInput = { businessId: string; bookingId: string; amendmentId: string; amendmentRevision: number; bookingRevisionFingerprint: string; currency: string; lines: QuoteLine[]; discounts?: DiscountInput[]; tax: TaxSnapshot; ledger: FinancialLedgerSnapshot; issuedAt: string; authoritativeRevisionVerified?: boolean };
export type DiscountAllocationResult = { discount: DiscountInput; allocations: Record<string, Money> };
export type FinancialQuoteCandidate = { actionable: false; businessId: string; bookingId: string; amendmentId: string; amendmentRevision: number; currency: string; lines: Array<QuoteLine & { subtotalCents: Money; discountCents: Money; totalCents: Money }>; tax: TaxSnapshot; subtotalCents: Money; taxCents: Money; grandTotalCents: Money; netAppliedPaidCents: Money; unappliedFundsCents: Money; outstandingBalanceCents: Money; overpaymentCents: Money; expiresAt: string; bookingRevisionFingerprint: string; financialFingerprint: string; manualReviewRequired: boolean };

const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const fail = (code: ConstructorParameters<typeof FinancialCalculationError>[0], message: string): never => { throw new FinancialCalculationError(code, message); };
const bi = (value: unknown, label: string, min = 0): bigint => { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) fail("invalid_input", `${label} must be a safe integer >= ${min}.`); const safeValue = value as number; return BigInt(safeValue); };
const num = (value: bigint, label: string): number => { if (value < -MAX || value > MAX) fail("invalid_input", `${label} exceeds safe integer bounds.`); return Number(value); };
const add = (values: bigint[], label: string): bigint => { const total = values.reduce((a, b) => a + b, 0n); if (total < -MAX || total > MAX) fail("invalid_input", `${label} overflow.`); return total; };
const mul = (a: bigint, b: bigint, label: string): bigint => { const value = a * b; if (value < 0n || value > MAX) fail("invalid_input", `${label} overflow.`); return value; };
const ident = (value: unknown, label: string) => { if (typeof value !== "string" || value.trim() === "") fail("invalid_input", `${label} is required.`); return value; };
const sorted = <T extends { lineId: string; kind: string; productId: string }>(values: T[]) => [...values].sort((a, b) => `${a.kind}:${a.productId}:${a.lineId}`.localeCompare(`${b.kind}:${b.productId}:${b.lineId}`));

export function canonicalize(value: unknown): unknown { if (Array.isArray(value)) return value.map(canonicalize); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, canonicalize(child)])); return value; }
export function canonicalJson(value: unknown): string { return JSON.stringify(canonicalize(value)); }
export function fingerprintFinancialState(value: unknown): string { return createHash("sha256").update(canonicalJson(value)).digest("hex"); }

function validateLines(lines: QuoteLine[]) {
  if (!lines.length) fail("invalid_input", "At least one quote line is required."); const ids = new Set<string>();
  for (const line of lines) { ident(line.lineId, "line identity"); ident(line.productId, "product identity"); if (ids.has(line.lineId)) fail("invalid_input", "Duplicate quote line identity."); ids.add(line.lineId); bi(line.quantity, "quantity", 1); bi(line.unitAmountCents, "unit amount"); }
  for (const parent of lines.filter(line => line.kind === "package" && line.chargeable !== false)) if (lines.some(child => child.parentLineId === parent.lineId && child.chargeable !== false)) fail("invalid_input", "Package parent and components cannot both be chargeable.");
}

export function allocateDiscountCents(lines: QuoteLine[], discount: DiscountInput): DiscountAllocationResult {
  ident(discount.discountId, "discount identity"); const amount = bi(discount.amountCents, "discount amount");
  if (new Set(discount.eligibleLineIds).size !== discount.eligibleLineIds.length) fail("invalid_input", "Discount eligibility contains duplicate line IDs.");
  const lineIds = new Set(lines.map(line => line.lineId)); if (discount.eligibleLineIds.some(lineId => !lineIds.has(lineId))) fail("invalid_input", "Discount eligibility references an unknown line.");
  const eligible = sorted(lines.filter(line => discount.eligibleLineIds.includes(line.lineId) && line.chargeable !== false)); if (!eligible.length && amount > 0n) fail("invalid_input", "Discount has no eligible lines.");
  const weights = eligible.map(line => discount.weights?.[line.lineId] ?? line.allocationWeight ?? num(mul(BigInt(line.quantity), BigInt(line.unitAmountCents), "discount weight"), "discount weight"));
  if (weights.some(weight => typeof weight !== "number" || !Number.isSafeInteger(weight) || weight <= 0)) fail("invalid_input", "Discount weights must be positive safe integers.");
  const totalWeight = add(weights.map(weight => BigInt(weight)), "discount weights"); const capacity = add(eligible.map(line => mul(BigInt(line.quantity), BigInt(line.unitAmountCents), "discount capacity")), "discount capacity"); if (amount > capacity) fail("invalid_input", "Discount exceeds eligible chargeable amount.");
  const floors = weights.map(weight => amount * BigInt(weight) / totalWeight); let remainder = amount - add(floors, "discount allocation"); const allocations: Record<string, number> = {};
  eligible.forEach((line, index) => { const allocation = floors[index] + (remainder > 0n ? (remainder--, 1n) : 0n); if (allocation > mul(BigInt(line.quantity), BigInt(line.unitAmountCents), "discount allocation capacity")) fail("invalid_input", "Discount makes an eligible line negative."); allocations[line.lineId] = num(allocation, "discount allocation"); });
  return { discount, allocations };
}

function reconcileLedger(snapshot: FinancialLedgerSnapshot) {
  if (!Number.isSafeInteger(snapshot.unappliedFundsCents) || snapshot.unappliedFundsCents < 0) fail("unreconciled_ledger", "Unapplied funds are invalid.");
  const identities = new Set<string>(); const payments = new Map<string, bigint>(); const appliedPayments = new Set<string>(); const refunds = new Map<string, bigint>(); let paid = 0n;
  for (const entry of snapshot.entries) {
    ident(entry.identity, "ledger identity"); if (identities.has(entry.identity)) fail("unreconciled_ledger", "Duplicate ledger identity."); identities.add(entry.identity); if (entry.bookingId !== snapshot.bookingId || entry.currency !== snapshot.currency) fail("unreconciled_ledger", "Ledger entry identity or currency mismatch.");
    const amount = bi(entry.amountCents, "ledger amount", 1);
    if (entry.status === "pending" || entry.status === "failed") fail("unreconciled_ledger", "Pending or failed ledger entries are not silently excluded.");
    if (entry.kind === "payment" && entry.status === "succeeded") { payments.set(entry.identity, amount); if (entry.applied) { appliedPayments.add(entry.identity); paid += amount; } }
    else if (entry.kind !== "refund" || entry.status !== "succeeded") fail("unreconciled_ledger", "Unsupported ledger state.");
  }
  for (const entry of snapshot.entries.filter(candidate => candidate.kind === "refund")) {
    const amount = bi(entry.amountCents, "refund amount", 1);
    const paymentId = entry.originalPaymentIdentity; if (typeof paymentId !== "string" || !payments.has(paymentId) || !appliedPayments.has(paymentId)) fail("unreconciled_ledger", "Refund is not linked to a successful applied payment.");
    const confirmedPaymentId = paymentId as string; refunds.set(confirmedPaymentId, (refunds.get(confirmedPaymentId) ?? 0n) + amount);
  }
  let refundTotal = 0n; for (const [paymentId, amount] of refunds) { const original = payments.get(paymentId)!; if (amount > original) fail("unreconciled_ledger", "Cumulative refunds exceed original payment."); refundTotal += amount; }
  if (refundTotal > paid || paid > MAX || refundTotal > MAX) fail("unreconciled_ledger", "Ledger totals overflow or refunds exceed successful applied payments.");
  return { netAppliedPaidCents: num(paid - refundTotal, "net applied paid"), manualReviewRequired: refundTotal > 0n };
}

function validateTax(tax: TaxSnapshot, lines: Array<QuoteLine & { subtotalCents: Money; discountCents: Money; totalCents: Money }>, issued: number) {
  const calculated = Date.parse(tax.calculatedAt); const expires = Date.parse(tax.expiresAt); if (!tax.provider || !tax.calculationId || !tax.inputFingerprint || Number.isNaN(calculated) || Number.isNaN(expires) || calculated > issued || expires <= calculated || expires <= issued) fail("tax_snapshot_invalid", "Tax snapshot timestamps or identity are invalid.");
  if (tax.mode !== "inclusive" && tax.mode !== "exclusive") fail("tax_snapshot_invalid", "Unsupported tax treatment.");
  const expected = new Map(lines.filter(line => line.chargeable !== false).map(line => [line.lineId, line])); const seen = new Set<string>(); let total = 0n;
  for (const result of tax.lines) { const line = expected.get(result.lineId); if (!line || seen.has(result.lineId)) fail("tax_snapshot_invalid", "Tax allocation is missing, duplicated or unexpected."); const confirmedLine = line as QuoteLine & { subtotalCents: Money; discountCents: Money; totalCents: Money }; seen.add(result.lineId); const base = bi(result.taxableBaseCents, "taxable base"); const taxAmount = bi(result.taxCents, "tax amount"); if (base !== BigInt(confirmedLine.taxable ? confirmedLine.totalCents : 0)) fail("tax_snapshot_invalid", "Taxable base does not reconcile after discount."); if (!confirmedLine.taxable && taxAmount !== 0n) fail("tax_snapshot_invalid", "Non-taxable lines cannot carry tax."); if (tax.mode === "inclusive" && (result.inclusiveTotalCents !== confirmedLine.totalCents || taxAmount > BigInt(confirmedLine.totalCents))) fail("tax_snapshot_invalid", "Inclusive tax total does not reconcile."); if (tax.mode === "exclusive" && result.inclusiveTotalCents !== undefined) fail("tax_snapshot_invalid", "Inclusive tax amount is unsupported in exclusive mode."); total += taxAmount; if (total > MAX) fail("invalid_input", "Tax total overflow."); }
  if (seen.size !== expected.size) fail("tax_snapshot_invalid", "Tax allocation coverage is incomplete."); return num(total, "tax total");
}

export function calculateFinancialQuote(input: QuoteInput): FinancialQuoteCandidate {
  ident(input.businessId, "business identity"); ident(input.bookingId, "booking identity"); ident(input.amendmentId, "amendment identity"); ident(input.bookingRevisionFingerprint, "booking revision fingerprint"); if (!/^[A-Z]{3}$/.test(input.currency) || input.ledger.currency !== input.currency) fail("invalid_input", "Currency mismatch."); if (!Number.isSafeInteger(input.amendmentRevision) || input.amendmentRevision < 1) fail("invalid_input", "Amendment revision is invalid."); validateLines(input.lines);
  const issued = Date.parse(input.issuedAt); if (Number.isNaN(issued)) fail("invalid_input", "Issue time is invalid."); const allocations = (input.discounts ?? []).map(discount => allocateDiscountCents(input.lines, discount).allocations);
  const lines = sorted(input.lines).map(line => { const subtotal = line.chargeable === false ? 0 : num(mul(BigInt(line.quantity), BigInt(line.unitAmountCents), "line subtotal"), "line subtotal"); const discount = num(add(allocations.map(allocation => BigInt(allocation[line.lineId] ?? 0)), "discount sum"), "discount sum"); if (discount > subtotal) fail("invalid_input", "Discount makes a line negative."); return { ...line, subtotalCents: subtotal, discountCents: discount, totalCents: subtotal - discount }; });
  const subtotalCents = num(add(lines.map(line => BigInt(line.totalCents)), "subtotal"), "subtotal"); const taxCents = validateTax(input.tax, lines, issued); const grand = input.tax.mode === "inclusive" ? BigInt(subtotalCents) : BigInt(subtotalCents) + BigInt(taxCents); const grandTotalCents = num(grand, "grand total"); const ledger = reconcileLedger(input.ledger); const taxExpires = Date.parse(input.tax.expiresAt); const expiresAt = new Date(Math.min(issued + 15 * 60_000, taxExpires)).toISOString();
  const normalizedTax = { ...input.tax, lines: [...input.tax.lines].sort((a, b) => a.lineId.localeCompare(b.lineId)) };
  const normalizedEntries = [...input.ledger.entries].sort((a, b) => a.identity.localeCompare(b.identity));
  const discounts = [...(input.discounts ?? [])].sort((a, b) => a.discountId.localeCompare(b.discountId)); if (new Set(discounts.map(discount => discount.discountId)).size !== discounts.length) fail("invalid_input", "Duplicate discount identity.");
  const base = { businessId: input.businessId, bookingId: input.bookingId, amendmentId: input.amendmentId, amendmentRevision: input.amendmentRevision, currency: input.currency, lines, discounts, tax: normalizedTax, subtotalCents, taxCents, grandTotalCents, netAppliedPaidCents: ledger.netAppliedPaidCents, unappliedFundsCents: input.ledger.unappliedFundsCents, outstandingBalanceCents: num(grand > BigInt(ledger.netAppliedPaidCents) ? grand - BigInt(ledger.netAppliedPaidCents) : 0n, "outstanding balance"), overpaymentCents: num(BigInt(ledger.netAppliedPaidCents) > grand ? BigInt(ledger.netAppliedPaidCents) - grand : 0n, "overpayment"), expiresAt, bookingRevisionFingerprint: input.bookingRevisionFingerprint, ledgerEvidence: { snapshotComplete: input.ledger.snapshotComplete, entries: normalizedEntries, unappliedFundsCents: input.ledger.unappliedFundsCents } };
  return { actionable: false, ...base, financialFingerprint: fingerprintFinancialState(base), manualReviewRequired: ledger.manualReviewRequired || !input.ledger.snapshotComplete };
}
export function assertQuoteFresh(quote: FinancialQuoteCandidate, current: { bookingRevisionFingerprint: string; now: string; taxInputFingerprint: string }) { if (quote.bookingRevisionFingerprint !== current.bookingRevisionFingerprint || quote.tax.inputFingerprint !== current.taxInputFingerprint) fail("stale_quote", "Supplied quote state is stale."); const now = Date.parse(current.now); if (Number.isNaN(now) || now >= Date.parse(quote.expiresAt)) fail("stale_quote", "Quote has expired."); }
