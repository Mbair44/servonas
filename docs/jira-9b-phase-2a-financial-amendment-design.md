# Jira #9B Phase 2A — Financial Amendment Design Contract

Status: documentation-only design. No executable application or database changes are included.

Baseline observed: `origin/main` at `d048dde95ea80e1f270068db675c74342d94b660`, merged PR #1051, 2026-12-08. A network refresh was attempted but Git could not write `.git/FETCH_HEAD`; this document records the available tracking ref rather than claiming a successful fetch.

## 1. Scope and preserved behavior

The existing #9A keep-original-price reschedule remains the default and is unchanged. Its trigger is `public.reschedule_linked_booking_operations()` in `supabase/migrations/20261203000200_safe_rental_reschedule_keep_pricing.sql`. It locks the booking, takes deterministic inventory advisory locks, validates capacity and blocked dates, updates the rental window and reservations atomically, moves an existing balance schedule, suppresses stale reminders/offers, and writes `booking_change_audit`.

The design also preserves the canonical ledger in `20261206000200_permanent_rental_payment_ledger.sql`, the historical reconciliation guard in `20261206000300_automatic_payment_historical_safety.sql`, completed payment rows, original invoices, customer agreements, and historical tax snapshots. Ticket #99 remains closed; no historical repair is part of this design.

## 2. Contract vocabulary

An amendment is a tenant-scoped, booking-scoped proposed revision. It never mutates the booking merely by being previewed or accepted. The original booking remains authoritative until commit.

Required immutable identities:

| Identity | Meaning |
|---|---|
| `amendment_id` | UUID for one proposed revision. |
| `business_id`, `booking_id` | Tenant and booking scope; every lookup is both-scoped. |
| `base_booking_revision` | Revision observed when preview was generated. |
| `amendment_revision` | Monotonic version of the amendment payload. |
| `pricing_mode` | `keep_original`, `new_date`, or `custom`. |
| `preview_fingerprint` | Hash of base revision, normalized dates/items/fees/discounts, pricing rules, tax result, inventory revision, and payment state. |
| `idempotency_key` | Client retry identity, unique per booking and operation. |
| `invoice_adjustment_id` | Immutable financial adjustment generated at commit. |
| `acceptance_id` | Customer/staff acceptance record for material changes. |

The browser may submit intent and identifiers only. Server-side services produce every money value and snapshot.

## 3. Lifecycle state machine

```text
draft
  -> previewed                 (authoritative preview succeeds)
  -> expired                   (preview TTL passes)

previewed
  -> awaiting_acceptance       (material change)
  -> ready_to_commit            (non-material or acceptance recorded)
  -> rejected                  (policy, authorization, tax, or inventory failure)
  -> expired

awaiting_acceptance
  -> ready_to_commit            (valid acceptance for exact fingerprint)
  -> rejected                  (customer declines)
  -> expired                   (acceptance TTL or preview TTL)

ready_to_commit
  -> committing                (single-use database claim)
  -> rejected                  (revision, inventory, payment, or tax guard fails)
  -> expired

committing
  -> committed                 (booking/invoice/reservation transaction succeeds)
  -> recovery_required         (external provider succeeded but database commit failed)

recovery_required
  -> committed                 (authorized idempotent recovery)
  -> rejected                  (authorized recovery resolution)

Any non-terminal state -> cancelled by authorized staff or customer policy.
```

`committed`, `rejected`, `expired`, and `cancelled` are terminal for the original amendment revision. `recovery_required` is not terminal: it is a restricted recoverable state entered only when external provider state is durable but database completion is uncertain. Only an authorized recovery owner may claim it, and recovery claims are single-owner, idempotent, and audited with attempt number, provider identity, result, and timestamp. Ordinary cancellation is prohibited while provider financial state is uncertain. It may transition only to `committed` after exact identity reconciliation or to `rejected` after an authorized manual resolution; unresolved cases remain `recovery_required`.

While an amendment is pending, the original booking, original reservation, invoice, payment history, and scheduled collection remain valid. A new-date hold may reserve additional capacity, but must not release the original reservation early.

## 4. Proposed immutable data model

The implementation should add a versioned amendment aggregate, not overwrite `bookings` or `invoices` history:

`booking_amendments`

- identity, tenant, booking, actor, source, pricing mode
- base booking revision and amendment revision
- original/proposed operational snapshots
- original/proposed financial snapshot IDs
- preview fingerprint and expiry
- lifecycle status
- customer acceptance ID
- payment authorization state
- invoice adjustment ID
- idempotency key
- failure/cancellation metadata and timestamps

`booking_amendment_financial_snapshots`

- immutable normalized line items, package/component expansion, fees, discounts, minimums
- tax snapshot and provider calculation ID
- original total, amended total, net paid, net refunded
- amount due now, authorized future collection, overpayment
- platform/processing fee treatment
- currency and calculation timestamp

`booking_amendment_acceptances`

- exact amendment revision and fingerprint
- actor/customer identity
- acceptance method and timestamp
- token hash and expiry for customer acceptance
- displayed financial summary hash

`invoice_adjustments`

- immutable link to original invoice and amendment
- debit/credit direction and line allocations
- tax adjustment snapshot
- resulting receivable balance
- status and idempotency identity

Existing `booking_change_audit` remains the human-readable audit trail; the new immutable records hold machine-reconcilable financial facts.

Phase 2B extends the existing `booking_amendments` record used by staged item and Smart Upsell amendments. All legacy statuses remain valid: `pending_payment`, `payment_processing`, `applying`, `paid`, `applied`, `failed`, `cancelled`, `expired`, and `application_failed`. The proposal fingerprint is content evidence, not an identity constraint; operation idempotency remains the `(booking_id,idempotency_key)` retry boundary. The additive migration records lifecycle events and constrains allowed values, but does not claim that PostgreSQL enforces the complete transition graph. Phase 2B transition validation remains in the internal service until a scoped persistent transition guard can preserve legacy Stripe reconciliation behavior.

The approved initial policies are final: overpayments require manual resolution with no automatic refund or transferable account credit; owners/admins may record staff acceptance with method, timestamp, and exact agreement revision; acceptance is required for increases, custom pricing, and material changes; custom pricing is owner/admin-only and may adjust rental, delivery, setup, teardown, and discounts while tax remains authoritative; previously refunded bookings require manual financial review; invoice adjustments are versioned and linked to the original invoice; previews expire after 15 minutes and acceptance/holds after 30 minutes; provider recovery is automated and idempotent before authorized finance/admin review; and increased automatic collection requires renewed customer authorization.

## 5. Authoritative pricing contract

No parallel pricing engine is proposed. The amendment service should compose existing services:

- `lib/rentalDatePricing.ts` and `lib/rentalPricing.ts` for date/duration pricing.
- `lib/discounts.ts` for promotion validation and snapshots.
- Existing delivery pricing service for address/jurisdiction-specific fees.
- Existing setup/teardown pricing services and persisted snapshots.
- Existing package/component expansion and inventory requirement resolution.
- `lib/financial/tax.ts` plus the #8 provider adapter for tax.
- Existing platform-fee and payment-allocation services.

The authoritative preview input is the normalized proposed booking, not a browser total. The output must contain a complete line-level breakdown and a calculation fingerprint.

Cent-level invariants:

```text
line_total = quantity * unit_price + line_adjustments
subtotal = sum(line_total) + minimum_adjustment
discounted_subtotal = max(0, subtotal - discounts)
pre_tax_total = discounted_subtotal + delivery + setup + teardown
grand_total = pre_tax_total + authoritative_tax
net_paid = max(0, successful_payments - successful_refunds)
amount_due = max(0, grand_total - net_paid - unapplied_credit)
overpayment = max(0, net_paid - grand_total)
authorized_future_collection <= amount_due
```

The revised total, amount due, overpayment, and future collection are separate values. `amount_paid_cents` must never be rewritten to make a revised total balance.

Future implementation must not clamp unexplained discrepancies into a valid balance. It must separately validate successful payments, successful refunds, unapplied amounts, receivables, and overpayments; any mismatch becomes a reconciliation failure. Unapplied amounts are not transferable account credit and must not be subtracted twice. Previously refunded bookings require manual financial review.

## 6. Tax dependency contract

#9B requires a tax interface with:

```ts
calculateAmendedTax({
  businessId,
  bookingId,
  amendmentId,
  lines,
  deliveryAddress,
  customerTaxProfile,
  currency,
  effectiveAt,
}): Promise<{
  provider: string;
  calculationId: string;
  jurisdiction: string;
  lineResults: Array<{ lineId: string; taxableCents: number; taxCents: number }>;
  taxTotalCents: number;
  sourceAddressSnapshot: Record<string, unknown>;
  calculatedAt: string;
  expiresAt: string;
}>
```

Requirements:

- Tax-exempt status is evaluated server-side and snapshotted.
- Delivery jurisdiction changes force recalculation.
- Historical tax snapshots remain immutable.
- Provider success must be tied to the exact amendment fingerprint.
- Expired calculations cannot commit.
- Provider failure blocks financial amendment commit.
- No fallback to old tax, zero tax, or manual tax is permitted unless the authoritative tax contract explicitly says that mode applies.
- Invoice adjustments carry their own tax allocation and provider calculation ID.

This does not require all of #8 to close if the independently verified interface above is complete, authoritative, persistent, fail-closed, and available in production. Without that interface, #8 remains a hard implementation and release blocker for repricing.

## 7. Invoice, payment, and reconciliation contract

Original invoices and completed Stripe transactions are immutable. An amendment creates a versioned debit/credit adjustment or equivalent adjustment invoice. It never edits historical invoice totals or payment rows.

Payment treatment:

- Successful payments remain allocated to the original booking/customer obligation.
- Successful refunds remain historical ledger events.
- New receivable balance is computed from the amended financial snapshot and net payment ledger.
- Overpayment is an explicit amendment outcome and may become customer credit or manual-review balance according to product policy.
- No automatic refund is created by this contract.
- Existing processing/platform fees remain historical; any new fee is calculated only for a new authorized payment.
- `payment_reconciliation_status = reconciliation_required` blocks financial amendment commit.

The commit transaction must lock the booking, amendment, relevant invoice/adjustment, and payment-allocation rows in a deterministic order. The canonical payment ledger remains the source of truth for completed transactions.

## 8. Scheduled collection contract

Scheduled collection is revision-aware:

- A collection job stores `booking_id`, `amendment_revision`, invoice/adjustment identity, expected amount, and idempotency key.
- A worker locks the booking and verifies that the scheduled revision is still current.
- It verifies reconciliation status, invoice status, balance, customer authorization, and no concurrent payment-processing state.
- A stale worker exits without creating a PaymentIntent.
- A webhook verifies connected account, PaymentIntent identity, amendment/invoice identity, expected amount, and current operation state before ledger insertion.

Behavior:

| Situation | Contract |
|---|---|
| Unchanged total/date | Preserve existing schedule if still valid. |
| Increased total | Require renewed authorization; never silently increase. |
| Reduced total | Cancel/replace future collection; preserve completed payments. |
| Changed date | Move only the uncollected schedule after successful amendment commit. |
| Fully paid | Cancel future collection; no new charge. |
| Overpaid | No collection and no automatic refund. |
| Previously refunded | Recompute from net ledger; require explicit policy review if ambiguous. |
| Processing payment | Amendment waits/rejects; it cannot race the ledger. |
| Retryable failure | Retry only the same idempotent operation and expected amount. |
| Permanent failure | Leave receivable open and emit one failure event. |

Existing card-on-file authorization is not authorization for an increased amount.

While an amendment is pending, the original booking remains authoritative. A legitimate scheduled payment may complete normally; it must be recorded in the canonical ledger and idempotently reconciled. Its arrival changes the payment-state component of the proposal fingerprint and invalidates previews based on the prior payment state. Future amendment commit must serialize against active collection operations; a pending draft must not cancel, modify, or increase an existing authorized collection.

## 9. Inventory and external-provider recovery

Reuse the existing deterministic advisory locks and reservation validation from #9A and staged amendments. For a date change:

1. Lock booking and amendment revision.
2. Acquire all affected resource locks in sorted resource-ID order.
3. Validate the proposed window against reservations, active holds, blocked dates, packages, and components.
4. Create a temporary hold for the proposed window.
5. Obtain customer acceptance and any required payment authorization.
6. Revalidate the fingerprint and inventory under the locks.
7. In one database transaction, insert the adjustment, replace reservation dates, update booking revision, update schedule, and mark the amendment committed.
8. Release the old hold/reservation only after the new reservation is durable.

Tax and Stripe calls do not participate in the database transaction. Provider results therefore use an outbox/recovery record with an idempotency key. If a provider succeeds and database commit fails, recovery must either:

- deterministically complete the same amendment using the recorded provider identity, or
- perform an explicitly approved compensating provider action, never a second charge.

The recovery worker must not manufacture a successful booking amendment from a provider event that does not match the exact tenant, booking, amendment revision, amount, and connected account.

Phase 2B does not implement this recovery worker, webhook change, scheduled-payment change, inventory hold, or financial commit path.

## 10. Authorization and agreement contract

Initial policy:

- Keep-original reschedule: existing schedule-management authorization.
- New-date pricing: owner/admin approval, with customer acceptance for increases/material changes.
- Custom pricing: owner/admin only.
- Future delegated financial adjustment: separate capability, not inferred from generic booking edit permission.
- Customer-initiated reschedule: creates a requested amendment; business approval is required before commit.

Material change includes increased total, changed deposit/future collection, changed rental items, changed delivery obligations, and custom pricing. The acceptance token is single-use, tenant/booking/amendment/revision/fingerprint scoped, expiring, and stored hashed. Staff-recorded acceptance must record actor and method and be allowed only under the approved financial permission.

## 11. Shared web/mobile API contract

Both clients use the same server contract:

`POST /api/bookings/{bookingId}/amendments/preview`

- Input: proposed dates, normalized items, pricing mode, custom adjustments, delivery/setup/teardown selections, idempotency key.
- Output: amendment ID, base revision, full financial snapshot, tax status, inventory status, acceptance requirement, preview fingerprint, expiry.

`POST /api/bookings/{bookingId}/amendments/{amendmentId}/accept`

- Input: acceptance token or authorized staff acceptance, exact fingerprint.
- Output: ready-to-commit state or rejection.

`POST /api/bookings/{bookingId}/amendments/{amendmentId}/commit`

- Input: exact fingerprint and idempotency key.
- Output: committed booking revision, adjustment/invoice identity, balance/overpayment, and any separately authorized collection action.

All responses are server-derived. Mobile and web must not calculate or submit authoritative totals.

## 12. Scenario matrix

| Scenario | Expected result | Failure handling |
|---|---|---|
| Original-price reschedule | Existing #9A path; totals/tax/payments unchanged. | Transaction rollback preserves old dates/reservations. |
| New-date increase | New total and tax snapshot; acceptance and renewed collection authorization. | No commit without both. |
| New-date reduction | Lower revised total; explicit credit/overpayment if net paid exceeds total. | No automatic refund. |
| Custom negotiated price | Owner/admin adjustment, mandatory reason, authoritative tax, acceptance if material. | Reject unauthorized or untaxed override. |
| Unpaid | New receivable calculated from revised total. | No payment row created by preview. |
| Deposit paid | Deposit remains historical; due/credit recalculated. | Preserve completed transaction. |
| Partial payment | Net paid remains ledger-derived. | Reconciliation exception blocks. |
| Fully paid | No future collection; possible overpayment. | No automatic refund. |
| Previous refund | Recompute net paid from ledger. | Ambiguous history fails closed. |
| Overpayment | Explicit overpayment state. | Do not silently convert to refund. |
| Reconciliation exception | Amendment rejected. | Existing booking remains valid; no #99 repair. |
| Scheduled payment processing | Serialize against payment operation. | No stale amendment commit or duplicate charge. |
| Tax provider failure | Reject financial amendment. | Keep original booking/reservation. |
| Inventory unavailable | Reject or expire hold. | Original reservation remains. |
| Acceptance expired | Mark expired. | Require new preview. |
| Hold expired | Mark expired and release only the temporary hold. | Original reservation remains. |
| Duplicate submission | Return the same amendment/operation. | Unique idempotency constraints. |
| Concurrent amendments | Serialize by booking and resource locks. | Stale one rejects. |
| Provider success/DB failure | Recovery by provider identity and amendment idempotency. | No duplicate charge; manual review if unrecoverable. |
| Unauthorized user | Reject before financial preview/commit. | No data leakage across tenant. |
| Cross-tenant request | Return not-found/authorization failure. | No mutation or timing-sensitive detail. |

## 13. Required tests

Before implementation is accepted, add executable tests for:

- State-machine transitions and expiry.
- Fingerprint mismatch and booking-revision mismatch.
- All pricing modes and cent-level invariants.
- Packages/components, date pricing, discounts, delivery, setup, teardown, minimums, tax, deposits, and platform fees.
- Tax provider success, failure, expiry, jurisdiction change, and tax exemption.
- Invoice adjustment immutability and payment allocation.
- No mutation of completed payments or original invoices.
- No automatic refund for overpayment.
- Increased collection requires new authorization.
- Scheduled worker/webhook stale-revision rejection.
- Payment-processing race.
- PostgreSQL concurrent amendment and inventory-lock tests.
- Hold expiration and rollback.
- Duplicate submission and webhook replay.
- External-provider success followed by database failure and recovery.
- Owner/admin-only custom pricing and tenant isolation.
- Customer acceptance token scope, expiry, and replay.
- Web/mobile contract tests using the same fixtures.
- Regression coverage for #9A, including dates, reservations, balance schedule, audit, and notifications.

No tests are claimed as passing in this design-only phase; Vitest was unavailable in the Phase 1 isolated worktree.

## 14. Dependency and blocker matrix

| Dependency | Design classification |
|---|---|
| #9A | Preserved; regression release blocker. |
| #8 | Hard blocker unless the independent authoritative tax interface is delivered and verified. |
| #32 | Coordination required for complete price composition. |
| #36 | Coordination required for package/component expansion. |
| #38 | Hard blocker for amended delivery pricing. |
| #39 | Coordination required for setup/teardown amendment snapshots. |
| #45 | Reusable foundation; concurrency regression is a release blocker. |
| #98 | Coordination required for idempotent amendment communications. |
| #99 | Preserved safety dependency; unresolved reconciliation remains a hard fail-closed condition. |
| #116 | Coordination required; no automatic refunds in this contract. |
| #117 | Coordination required and release blocker for increased scheduled collections. |

## 15. Implementation PR sequence

1. Financial amendment schema/state contract and immutable snapshot model.
2. Authoritative pricing composition and #8 tax adapter contract.
3. Invoice adjustment and payment-allocation integration.
4. Revision-aware scheduled collection and webhook guards.
5. Inventory hold, replacement transaction, and recovery worker.
6. Authorization, acceptance, and audit integration.
7. Web API and office workflow.
8. Mobile API consumer and mobile workflow.
9. Communications, observability, and production acceptance gates.

Each PR must remain narrowly scoped. No historical ledger cleanup, unrelated migration, merge, deployment, charge, refund, or production mutation is included.

## 16. Approved product decisions

Matthew approved the following initial policies: manual-resolution overpayments with no automatic refund or transferable credit; owner/admin staff-recorded acceptance; acceptance for price increases, custom pricing, and material agreement changes; owner/admin-only custom pricing covering rental, delivery, setup, teardown, and discounts while tax remains authoritative; manual review for previously refunded bookings; versioned adjustment invoices linked to originals; 15-minute previews and 30-minute acceptance/hold windows; automated idempotent provider recovery followed by authorized finance/admin review; and renewed customer authorization for increased automatic collections.

## Recommendation

**NO-GO for functional implementation until the contracts above are approved and the #8/#117 interfaces are verified.**

**GO for implementation planning and review of this documentation-only contract.**

Phase 2B may implement only the non-financial lifecycle/fingerprint foundation. PostgreSQL migration and concurrency verification are required before merge; no database verification is claimed when the local PostgreSQL server cannot start.
