# Jira #9B — Phase 3 PR 2A Financial Calculation Contract

Status: documentation-only contract. PR 2 implementation remains NO-GO. This document authorizes no application code, migration, production SQL, Stripe operation, ledger mutation, invoice adjustment, inventory replacement, scheduled-payment mutation, deployment, or customer-facing endpoint.

## 1. Scope and authority

PR 2A defines the financial calculation contract. The authoritative calculation is server-side, integer-cent based, deterministic, immutable once issued, and bound to a booking revision/state fingerprint. Client totals, displayed summaries, PR 1 acceptance evidence, Stripe responses, and tax-provider responses are inputs or evidence only; none is financial commit authority.

Invoice adjustment and ledger mutation remain PR 3. Scheduled-payment identity and collection authorization remain PR 4. Financial commit and inventory replacement remain PR 5.

## 2. Integer-cent accounting model

All monetary values are signed integers in the booking currency’s minor unit. No floating-point arithmetic is permitted. Each line has a stable `line_id`, `quantity`, `unit_amount_cents`, `taxability`, and `allocation_basis`.

For each line:

```text
line_subtotal = quantity × unit_amount_cents
```

Rental and package lines are authoritative server-selected prices for the quote’s effective rental dates. Package components are expanded into deterministic component lines, while the package parent is non-chargeable or represented by one chargeable package line, never both.

Fee lines are explicit and independently identifiable:

```text
delivery_subtotal = Σ delivery line subtotals
setup_subtotal    = Σ setup line subtotals
teardown_subtotal = Σ teardown line subtotals
fee_subtotal      = delivery_subtotal + setup_subtotal + teardown_subtotal
```

Discounts are negative adjustment lines. A discount may be percentage-based or fixed, but the server resolves it to integer cents before tax. Percentage discounts use exact rational arithmetic and the contract’s deterministic allocation order; they are never independently rounded per item before allocation.

For a discount amount `D` allocated over eligible positive lines with weights `w_i`:

```text
raw_i = D × w_i / Σw
floor_i = floor(raw_i)
remainder = D - Σfloor_i
```

The remainder is assigned one cent at a time to eligible lines in canonical order `(line_type, product_id, line_id)`. The resulting allocations sum exactly to `D`.

Tax-exclusive calculation:

```text
taxable_base_i = max(line_subtotal_i - allocated_discount_i, 0)
tax_i          = provider_returned_tax_i
subtotal       = Σ positive lines + Σ discount lines
tax_total      = Σ tax_i
grand_total    = subtotal + tax_total
```

Tax-inclusive calculation:

The provider or configured tax authority supplies the authoritative tax-inclusive amount and extracted tax allocation. The extracted tax is not added again:

```text
inclusive_line_total_i = provider_returned_inclusive_amount_i
extracted_tax_i        = provider_returned_extracted_tax_i
grand_total            = Σ inclusive_line_total_i + non-taxable adjustments
tax_total              = Σ extracted_tax_i   -- reporting only
```

For a trusted inclusive rate only, extraction is integer-safe and remainder-allocated:

```text
extracted_tax = round_half_up(inclusive_amount × rate / (1 + rate))
net_amount    = inclusive_amount - extracted_tax
```

The provider result takes precedence whenever the provider is authoritative. A tax amount is never added to an already inclusive line total.

Non-taxable fees are explicit positive chargeable lines in `subtotal`; they are never added a second time as a separate fee term. Taxable fees are included in the provider tax input and their returned tax is added once.

Canonical quote total:

```text
grand_total_cents = Σ chargeable line totals + Σ tax-exclusive tax
```

The quote is invalid if any line is missing, duplicated, negative outside an explicit discount/refund context, non-integral, tax allocation does not sum, or the total does not reconcile exactly.

## 3. Payment and balance contract

Only successful, reconciled payment ledger entries for this booking and currency count toward the booking’s collected amount:

```text
successful_applied_payments = Σ successful payment amounts applied to this booking
successful_refunds          = Σ successful refund amounts linked to those payments
net_applied_paid            = successful_applied_payments - successful_refunds
unapplied_funds             = Σ separately identified unapplied payment credits
outstanding_balance         = max(grand_total - net_applied_paid, 0)
overpayment                 = max(net_applied_paid - grand_total, 0)
```

Unapplied funds are not included in `net_applied_paid` and are not silently assigned to an amended booking. They may be shown separately and require an explicit, authorized allocation operation in a later PR. A credit must have one immutable ownership and allocation state; it cannot be counted both as unapplied and applied.

Any negative balance, refund exceeding its original successful payment, orphan refund, currency mismatch, missing booking identity, or ledger state that cannot be reconciled exactly fails closed. Legitimate repeated provider deliveries are accepted only when they resolve to the same immutable provider event identity and identical amount/booking/currency; a second financial entry for that identity is rejected. The engine returns a recoverable validation error and does not clamp, repair, create a credit, issue a refund, or alter historical records.

Overpayment always requires explicit manual resolution. It is not silently converted to a credit, refund, or amended-booking payment.

Refund arithmetic remains valid for a correctly linked successful refund. Separately, a booking with any prior successful refund is flagged for the mandatory manual-review policy; no automatic re-collection or refund reversal is implied.

## 4. Amendment-specific authoritative tax interface

The adapter accepts a complete server-built request:

```ts
type AmendmentTaxRequest = {
  bookingId: string
  businessId: string
  amendmentId: string
  quoteId: string
  bookingRevisionFingerprint: string
  currency: string
  jurisdiction: {
    origin?: AddressSnapshot
    destination: AddressSnapshot
    service?: AddressSnapshot
  }
  customerTaxProfile?: TaxProfileSnapshot
  exemption?: ExemptionSnapshot
  lines: Array<{
    lineId: string
    category: 'rental' | 'package' | 'delivery' | 'setup' | 'teardown' | 'discount'
    amountCents: number
    quantity: number
    taxCode: string
    taxable: boolean
  }>
  calculationMode: 'exclusive' | 'inclusive'
}
```

The result must include:

```ts
type AmendmentTaxResult = {
  provider: string
  providerCalculationId: string
  calculatedAt: string
  expiresAt: string
  jurisdictionSnapshot: object
  customerTaxProfileSnapshot: object | null
  exemptionSnapshot: object | null
  lineAllocations: Array<{
    lineId: string
    taxableBaseCents: number
    taxCents: number
    inclusiveTotalCents?: number
    taxCode: string
  }>
  totalTaxCents: number
  inclusive: boolean
  inputFingerprint: string
}
```

The adapter fails closed when provider identity, calculation ID, jurisdiction, address, exemption/profile snapshot, line allocation, expiration, or input fingerprint is missing or inconsistent. A tax result is invalid after expiration, material address/profile/jurisdiction change, quote revision change, line change, provider invalidation, or tax-rule invalidation. Tax results are immutable snapshots; recalculation creates a new calculation ID and invalidates the prior result.

## 5. Canonical booking revision/state fingerprint

The authoritative fingerprint is a server-generated SHA-256 over canonical JSON containing:

```text
booking identity and tenant
canonical booking revision source
reservation dates and timezone
staged item-amendment state
#9A rescheduling state
Smart Upsell selections and versions
authoritative rental/package/fee inputs
discount inputs
successful applied payment and refund ledger versions
unapplied-credit allocation versions
scheduled-payment identity/version
invoice/quote references
tax calculation identity and invalidation version
```

The source must be one existing authoritative revision/version mechanism shared by #9A, staged amendments, and Smart Upsells. PR 2B must not manufacture a counter. Pure calculations may run against an explicitly supplied, validated test snapshot without claiming that a production canonical revision has been verified. Production integration must refuse an authoritative quote until the shared source is confirmed.

Canonical JSON uses sorted object keys, normalized decimal-free integer cents, normalized UUID/text casing rules, explicit nulls, UTC timestamps, sorted arrays by stable IDs, and no presentation-only fields.

## 6. Deterministic quote and financial fingerprints

The financial fingerprint is SHA-256 over canonical JSON containing:

```text
fingerprint_version
business_id, booking_id, amendment_id
booking_revision_fingerprint
currency
effective rental dates
all ordered line identities, quantities, prices, discounts and allocations
tax provider/calculation ID and tax input fingerprint
tax mode and line tax allocations
grand total
payment/refund/unapplied-fund snapshot versions
quote expiration
```

The immutable quote stores the complete input snapshot, line items, tax snapshot, totals, balance, expiration, authorization metadata, and both fingerprints. Quote expiration is server-derived and bounded. Any material input change, tax invalidation, payment/refund mutation, booking revision change, or schedule version change makes the quote stale. A stale quote cannot be accepted or committed.

## 7. Custom pricing authorization

Custom pricing requires an authenticated server-side owner or administrator for the tenant, with actor identity derived from the session and verified against the tenant. The client may request a mode, but cannot supply authoritative totals, tax, discount allocation, authorization evidence, or actor identity. Manager/staff roles cannot create custom pricing unless a separately approved policy grants that capability. Every custom adjustment requires an explicit reason and immutable actor/audit evidence.

PR 1 acceptance evidence is operational evidence only. It may be linked to a future quote by revision, displayed-summary hash, actor, method, and expiry, but it never authorizes financial commit. A quote requires its own authoritative fingerprint, tax snapshot, displayed-summary hash, valid acceptance binding, and server authorization.

## 8. Transaction and concurrency contract

All future financial calculations use this lock order:

```text
tenant → booking → amendment → canonical booking revision source
      → quote/revision → payment/refund snapshot → schedule snapshot
```

External tax and payment-provider calls occur outside the database transaction. Their immutable request fingerprints and provider IDs are persisted only by later authorized PRs. Before final persistence, the server rechecks the canonical fingerprint under the lock. Any mismatch produces `stale_quote` and no financial mutation.

The pure engine generates deterministic fingerprints and validates freshness only. Persistent idempotency, locking, duplicate quote suppression, and concurrent-request serialization are deferred to PR 2D and must not be represented as proven by unit tests. A reused idempotency key with any material difference will be rejected by the later persistence boundary.

## 9. Dependency matrix

| Dependency | PR 2A contract | Independent now? | Required before financial commit |
|---|---|---:|---:|
| PR 1 lifecycle evidence | Link-only, no authority | Yes | Valid quote and acceptance binding |
| #8 tax | Interface and fail-closed adapter boundary | Contract only | Production-capable tax snapshot |
| #117 scheduled payments | Snapshot/version input only | Contract only | Revision-aware collection authorization |
| #9A rescheduling | Canonical revision input | No if revision source is incomplete | Shared authoritative revision |
| Staged amendments | Canonical state input | No if writes bypass revision source | Shared state fingerprint |
| Smart Upsells | Canonical selection/version input | No if writes bypass revision source | Shared state fingerprint |
| PR 3 ledger/invoice | Read-only ledger inputs | Yes for pure calculation | Atomic ledger mutation |
| PR 4 schedules | No mutation | Yes for pure calculation | Schedule revision guards |
| PR 5 commit/inventory | Explicitly excluded | No | Final financial transaction |

Calculations that can safely proceed before production Stripe Tax readiness are pure integer arithmetic tests, canonicalization, discount allocation, quote fingerprinting, stale-input detection, and sanitized tax-adapter contract tests. No production-capable financial quote may become reachable until #8’s authoritative adapter and required configuration are verified.

## 10. Required accounting scenarios

The following examples use cents, tax-exclusive amounts unless noted, and assume all inputs are otherwise valid.

| # | Scenario | Inputs | Expected result |
|---:|---|---|---|
| 1 | Rental increase | Rental 10,000 → 12,000; no tax | Grand total 12,000; increase 2,000 |
| 2 | Rental decrease | Rental 12,000 → 10,000; no tax | Grand total 10,000; decrease 2,000; no automatic refund |
| 3 | Fully paid | Quote 10,000; successful applied payment 10,000 | Paid 10,000; outstanding 0; overpayment 0 |
| 4 | Partially paid | Quote 10,000; applied payment 4,000 | Outstanding 6,000 |
| 5 | Inclusive tax | Inclusive line 10,000, 10% tax | Extracted tax 909; net 9,091; grand total remains 10,000 |
| 6 | Exclusive tax | Net line 10,000, 10% tax | Tax 1,000; grand total 11,000 |
| 7 | Mixed taxable/exempt | Taxable 10,000 at 10%; exempt 5,000 | Tax 1,000; grand total 16,000 |
| 8 | Delivery/setup/teardown | Rental 10,000 + delivery 1,000 + setup 500 + teardown 500 | Subtotal and grand total 12,000 before tax |
| 9 | Fixed discount | Eligible lines 10,000 and 5,000; discount 1,500 | Allocated discounts sum exactly -1,500; subtotal 13,500 |
| 10 | Percentage discount | Eligible subtotal 10,000; 15% | Discount -1,500; subtotal 8,500 |
| 11 | Package allocation | Package components 6,001 and 3,999; package discount 1,000 | Allocations sum -1,000; no residual cent |
| 12 | Successful refund | Applied payment 10,000; successful refund 2,000; quote 10,000 | Net paid 8,000; outstanding 2,000 |
| 13 | Unapplied funds | Quote 10,000; applied payment 4,000; unapplied credit 3,000 | Outstanding 6,000; unapplied shown separately as 3,000 |
| 14 | Overpayment | Quote 10,000; applied payment 11,000 | Overpayment 1,000; manual resolution required |
| 15 | Rounding remainder | Discount 100 over three equal-weight lines | Allocations 34,33,33 in canonical line order; a discount above eligible capacity is rejected |
| 16 | Invalid negative ledger | Successful payment 5,000; refund 6,000 | Fail closed; no balance or credit produced |
| 17 | Duplicate/unreconciled payment | Same provider payment represented twice | Fail closed; no double counting |
| 18 | Expired tax calculation | Quote valid, tax result expired | Fail closed with tax-expired error; no quote authority |
| 19 | Concurrent booking change | Quote fingerprint A; booking changes to fingerprint B before persist | Reject stale quote; no financial mutation |
| 20 | Persistent idempotency boundary | Two identical idempotency requests | Pure PR 2B calculation does not claim persistence; idempotent replay is deferred to PR 2D |
| 21 | Database concurrency boundary | Same operation submitted concurrently | Pure PR 2B calculation does not claim locking/serialization; database concurrency is deferred to PR 2D |
| 22 | Refunded booking | Prior successful refund exists under manual-review policy | Fail closed to manual review; no automatic collection/refund |

## 11. Precise PR 2B implementation specification

PR 2B is a server-only pure calculation engine. It may add TypeScript domain types, canonicalization utilities, integer-cent arithmetic, deterministic discount allocation, fingerprint generation, stale-input validation, and unit/property tests. It must not add routes, UI, mobile code, database migrations, RPCs, Stripe calls, tax-provider production calls, invoice changes, payment changes, inventory changes, schedule changes, ledger writes, or financial commit states.

Required modules:

```text
FinancialMinorUnit
CanonicalBookingFinancialState
CanonicalLineItem
DiscountAllocationResult
AuthoritativeTaxSnapshot
ImmutableFinancialQuote
FinancialLedgerSnapshot
FinancialCalculationError
calculateFinancialQuote(input)
allocateDiscountCents(lines, discount)
fingerprintFinancialState(state)
assertLedgerReconciles(snapshot)
assertQuoteFresh(quote, currentState)
```

`calculateFinancialQuote` must:

1. Reject non-integer, overflow, currency-mismatched, incomplete, negative-invalid, or unreconciled inputs.
2. Expand rental/package/fee lines deterministically.
3. Allocate discounts exactly with no residual cents.
4. Treat inclusive tax totals as already tax-inclusive.
5. Require an authoritative, unexpired tax snapshot for any authoritative quote; pure test candidates may use an explicitly supplied validated snapshot and are always marked non-actionable.
6. Reconcile successful payments, refunds, and unapplied funds without double counting.
7. Produce an immutable quote candidate and deterministic financial fingerprint.
8. Reject stale supplied state; persistent idempotency and concurrency guarantees are deferred to PR 2D.
9. Never mutate an invoice, payment, refund, booking, inventory, schedule, tax record, or ledger.

PR 2B acceptance criteria:

- All 22 scenarios have exact automated assertions.
- Property tests prove integer conservation for line totals and discount allocation.
- Inclusive tax is never added twice.
- Invalid ledger states fail closed.
- Identical fingerprints are stable across semantically irrelevant ordering and repeated execution.
- Persistent idempotency and database concurrency are explicitly deferred to PR 2D and are not proven by pure unit tests.
- Material changes alter the fingerprint.
- Stale quotes are rejected.
- Existing #9A, staged-amendment, Smart Upsell, and booking-management regression suites pass without financial mutations.
- Typecheck, lint, full CI, and PostgreSQL-independent static checks pass.
- A separate approval is required before the engine is connected to PR 1, #8, #117, Stripe, invoices, payments, inventory, schedules, or customer-facing surfaces.

## 12. Verdict

PR 2A documentation: GO for independent review.

PR 2B implementation: conditional GO only after approval of this contract and confirmation of the canonical booking revision source.

Financial quote reachability, tax-provider integration, invoice/ledger mutation, scheduled-payment mutation, and financial commit remain NO-GO.
