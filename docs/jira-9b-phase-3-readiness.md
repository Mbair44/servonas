# Jira #9B Phase 3 Readiness — Financial Safety Contracts

Status: documentation-only readiness investigation. No application, migration, customer-data, payment, Stripe, invoice, or scheduled-payment changes are included.

Investigation baseline: `origin/main` at `b816be755c91c1aa7933f6498b35a8bdfd087f24`, refreshed from GitHub on 2026-12-08 (America/Phoenix). The Phase 2C merge `d74d5eca8dac18381be7cfbd98467b452bbac9de` is an ancestor of this baseline.

## Verdict

**NO-GO for financial Phase 3 implementation.** The current repository has useful pricing, tax, ledger, inventory, lifecycle, and scheduled-payment components, but the interfaces are not yet a complete amendment-safe financial contract.

**Conditional GO for a first limited implementation PR** after this contract is approved: a database-backed lifecycle/acceptance contract only, with no quote mutation, invoice adjustment, payment, Stripe, tax-provider, inventory replacement, or scheduled-payment mutation. That PR must be independently reviewable and must preserve staged item amendments, Smart Upsells, and #9A.

## 1. Verified source of truth

The investigation reviewed the merged source directly, including:

- `lib/bookingManage/amendmentLifecycle.ts`
- `lib/bookingManage/amendmentPreview.ts`
- `lib/bookingManage/stagedAmendments.ts`
- `lib/bookingManage/addRentalItems.ts`
- `supabase/migrations/20261208000200_booking_amendment_lifecycle_foundation.sql`
- `supabase/migrations/20261208000300_booking_amendment_lifecycle_permissions.sql`
- `supabase/migrations/20261203000200_safe_rental_reschedule_keep_pricing.sql`
- `supabase/migrations/20260915000100_booking_balance_charge_schedule.sql`
- `supabase/migrations/20260926000200_sync_scheduled_payment_attempts.sql`
- `supabase/migrations/20260927000300_schedule_authorized_booking_balance_charges.sql`
- `lib/bookingTax.ts`
- `lib/bookingTaxProvider.ts`
- `lib/financial/bookingBalance.ts`
- `lib/financial/recurringBilling.ts`
- `lib/financial/customerBalancePaymentFulfillment.ts`
- `app/api/cron/financial/route.ts`
- `tests/amendmentLifecycle.test.ts`
- `tests/amendmentLifecycleMigration.test.ts`
- `tests/amendmentLifecycleAtomic.test.ts`
- `tests/bookingTax.test.ts`
- `tests/automaticPaymentReconciliationPhase1B.test.ts`
- `tests/authorizedBookingBalanceScheduling.test.ts`
- `tests/jobRescheduleOperations.test.ts`
- `tests/stagedBookingAmendments.test.ts`
- `tests/smartUpsellFinancial.test.ts`

The relevant tax and scheduled-payment capability was verified from actual code and migrations, not inferred from issue or PR titles.

## 2. Current implementation delta from Phase 2A

Phase 2C now provides additive amendment columns, legacy status compatibility, proposal fingerprint storage, tenant/amendment lifecycle-event identity, RLS, and hardened table privileges. It does not provide:

- a database-enforced legal transition graph;
- immutable acceptance or agreement-revision records;
- a complete amendment financial snapshot aggregate;
- an amendment-specific tax calculation contract and persisted tax allocation;
- invoice-adjustment persistence;
- revision-aware scheduled-payment identity and stale-worker guards;
- a single financial commit transaction spanning booking, inventory, invoice, ledger, tax, and schedule state;
- an outbox/recovery workflow for provider success followed by database failure.

The current TypeScript lifecycle helper has useful validation: canonical proposal normalization, SHA-256 proposal fingerprints, idempotency-fingerprint mismatch rejection, TTL checks, acceptance fingerprint/revision checks, actor-role checks, and a transition matrix. Those checks are application-level only. In particular, `recovery_required` is currently allowed to resolve to `committed` or `rejected` by helper logic, but there is no persistent authorized recovery claim, attempt record, or database guard.

The current staged-amendment path remains intentionally compatible with legacy `pending_payment`, `payment_processing`, `applying`, `paid`, `applied`, `failed`, `cancelled`, `expired`, and `application_failed` records. It accepts an authoritative-looking snapshot at the server boundary and uses existing RPCs and Stripe idempotency, but it is not the Phase 3 financial commit contract.

## 3. Persistent lifecycle contract

### Aggregate and identity

Every amendment aggregate is keyed by `(business_id, amendment_id)` and binds:

- `booking_id`;
- `base_booking_revision`;
- monotonic `amendment_revision`;
- `pricing_mode`;
- proposal and financial fingerprints;
- idempotency key scoped to booking and operation;
- current lifecycle state;
- acceptance and financial-snapshot identities;
- failure, recovery, and audit metadata.

Every server query and mutation must scope by `business_id`, `booking_id`, and `amendment_id` as applicable. Cross-tenant requests must return an authorization/not-found result without revealing existence.

### Legal transitions

```text
draft                 -> previewed | cancelled | expired | rejected
previewed             -> awaiting_acceptance | ready_to_commit | cancelled | expired | rejected
awaiting_acceptance   -> ready_to_commit | cancelled | expired | rejected
ready_to_commit       -> committing | cancelled | expired | rejected
committing            -> committed | recovery_required | rejected
recovery_required     -> committed | rejected
committed             -> terminal
rejected              -> terminal
expired               -> terminal
cancelled             -> terminal
```

`recovery_required -> cancelled` is forbidden. Recovery requires an authorized recovery capability, a single-owner claim, exact provider identity reconciliation, attempt number, result, and audit timestamp. An unresolved provider outcome remains `recovery_required`.

The database transition function must accept the expected current state, expected amendment revision, actor identity, capability, transition idempotency key, and optional recovery claim. It must reject stale revisions, unauthorized actors, terminal-state changes, and illegal transitions. A unique transition idempotency key returns the original result on retry.

### Booking revision and concurrency

The commit function must lock the amendment and booking in deterministic order, verify `booking.revision = base_booking_revision`, then lock affected inventory resources in sorted ID order. A successful commit increments the booking revision exactly once. A concurrent amendment or #9A reschedule makes the stale amendment reject or require a new preview; it never overwrites the newer booking state.

### Failure behavior

Preview failure changes no booking, invoice, payment, reservation, or schedule state. Commit failure rolls back database work. An external-provider success with uncertain database completion creates or retains `recovery_required`; it never silently retries as a new charge.

## 4. Immutable revision and acceptance contract

Add immutable records for:

- `booking_amendment_revisions`: exact normalized operational proposal, pricing mode, base booking revision, proposal fingerprint, financial-snapshot identity, created/expired timestamps, and supersession identity;
- `booking_amendment_acceptances`: amendment ID, exact revision, exact financial fingerprint, actor/customer ID, acceptance method, displayed-summary hash, accepted timestamp, expiry, and hashed single-use token where customer acceptance is used.

An acceptance is valid only when all of the following match the current proposal:

1. tenant and booking;
2. amendment ID and revision;
3. proposal fingerprint and financial fingerprint;
4. displayed financial summary hash;
5. actor authorization or customer identity;
6. unexpired acceptance window;
7. unused acceptance token, when applicable.

Any material change invalidates prior acceptance and requires a new acceptance. Material changes include an increased total, changed deposit or future collection, changed rental items, changed delivery/setup/teardown obligations, custom pricing, tax-jurisdiction change, or payment-state change.

Owners/admins may record staff acceptance with actor, method, reason, timestamp, and exact revision. Staff acceptance is not inferred from generic booking-edit permission. Customer acceptance is required for increases and material changes unless an explicitly approved product policy says otherwise; increased automatic collection always requires renewed customer authorization.

Previews expire after 15 minutes. Acceptance and temporary holds expire after 30 minutes. Expiry invalidates acceptance and prevents commit; it does not alter the original booking or original reservation.

## 5. Authoritative financial quote contract

The server must produce a complete immutable quote from the proposed booking and current authoritative state. Client totals are intent only and are never payment authority.

The quote must include, in integer cents:

- rental lines, dates, durations, packages, components, quantities, options, and minimums;
- owner/admin custom rental adjustments with reason and actor identity;
- delivery, setup, teardown, and discounts with line allocations;
- taxability, jurisdiction, tax provider, calculation ID, line tax allocations, and source-address snapshot;
- original total and amended total;
- successful payments and successful refunds from the canonical ledger;
- unapplied amounts and reconciliation status;
- amount due now;
- outstanding balance;
- authorized future collection;
- explicit overpayment amount and manual-resolution status;
- currency, quote version, calculation timestamp, expiry, and deterministic financial fingerprint.

Required invariants:

```text
line_total = quantity * unit_price + line_adjustments
subtotal = sum(line_total) + minimum_adjustment
pre_tax_total = subtotal - discounts + delivery + setup + teardown
grand_total = pre_tax_total + authoritative_tax
net_paid = successful_payments - successful_refunds
amount_due = max(0, grand_total - net_paid - unapplied_amounts)
overpayment = max(0, net_paid - grand_total)
authorized_future_collection <= amount_due
```

Negative or unexplained reconciliation differences fail closed. `amount_paid_cents` is never rewritten to make a revised quote balance. Existing successful payments, refunds, invoices, and tax snapshots remain immutable. Overpayments require manual resolution; no automatic refund or transferable account credit is created.

Custom pricing is owner/admin-only and may adjust rental, delivery, setup, teardown, and discounts. Tax remains authoritative and cannot be overridden by a custom price. Previously refunded bookings require manual financial review. Any adjustment invoice is immutable, versioned, tax-allocated, and linked to the original invoice and amendment revision.

## 6. Tax dependency #8

### Verified current interface

`calculateBookingTax` in `lib/bookingTax.ts` calculates new quote tax from line inputs, discount allocation, delivery, tax settings, exemption state, and a provider. `bookingTaxProvider` in `lib/bookingTaxProvider.ts` calls connected-account Stripe Tax with:

- connected account ID;
- complete shipping/delivery address;
- inclusive/exclusive display mode;
- line references, amounts, and optional Stripe tax codes.

The provider returns a calculation ID, line results, provider metadata, tax breakdown, expiry, and address. It fetches all provider line items and rejects missing references, incomplete results, or unreconciled totals. Automatic provider failure is fail-closed; there is no zero-tax or old-tax fallback. Manual mode is an explicit configured tax mode, not an automatic fallback.

### Missing amendment interface

The current interface is new-quote capable, not amendment-complete. Phase 3 needs an amendment wrapper with this contract:

```ts
calculateAmendedTax({
  businessId,
  bookingId,
  amendmentId,
  amendmentRevision,
  lines,
  deliveryAddress,
  customerTaxProfile,
  currency,
  effectiveAt,
}): Promise<{
  provider: string;
  calculationId: string;
  jurisdiction: string;
  lineResults: Array<{lineId: string; taxableCents: number; taxCents: number}>;
  taxTotalCents: number;
  sourceAddressSnapshot: Record<string, unknown>;
  calculatedAt: string;
  expiresAt: string;
  fingerprint: string;
}>;
```

The wrapper must validate tenant registration/configuration, connected account, tax code mapping, complete address, customer exemption, currency, jurisdiction, and calculation expiry. It must persist the exact calculation ID, line allocations, source address, tax settings, exemption result, provider metadata, and amendment fingerprint. A jurisdiction or tax-profile change invalidates the quote. Missing authoritative inputs or provider failure blocks financial commit.

The existing staged item amendment path currently carries forward the booking tax amount in its preview; it is not evidence that amended tax is authoritative. That path remains unchanged until the new contract is separately implemented and accepted.

## 7. Scheduled-payment dependency #117

### Verified current behavior

Current scheduled collection is keyed primarily by booking/job/invoice/payment-operation identity. `balance_charge_scheduled_for` is created for authorized balances. `processCompletedJobBilling` checks scheduled time, current authoritative booking balance, payment authorization, payment method, connected account, and `guard_automatic_rental_collection` before creating a provider operation. The operation stores a stable Stripe idempotency key and can be `processing`, `provider_pending`, `requires_action`, `succeeded`, or `quarantined`.

Successful ledger payments synchronize payment attempts. Customer balance checkout fulfillment reconciles through the canonical invoice or rental payment RPC and clears the schedule only when the authoritative balance is zero. Ambiguous provider outcomes are quarantined rather than retried as a new identity.

### Missing revision-aware guards

Scheduled payment identity must additionally include:

- `amendment_id` or explicit original-booking identity;
- `amendment_revision`;
- invoice-adjustment identity;
- expected amount, currency, and financial fingerprint;
- authorization version and provider account;
- stable operation/idempotency key.

Before provider execution, a worker must lock the booking, schedule, payment operation, and relevant amendment rows in deterministic order and verify that the scheduled revision and fingerprint are current. A stale worker exits without creating a PaymentIntent. A reduced or cancelled future obligation cancels/replaces only the uncollected schedule. A fully paid booking clears future collection. An increased amount requires renewed customer authorization; saved-card presence is not authorization for the increase.

### Required edge behavior

| Situation | Required behavior |
|---|---|
| Payment already in flight | Serialize amendment commit against the operation; do not cancel or duplicate it. |
| Legitimate late webhook | Reconcile by connected account, provider identity, operation identity, and amount; never discard solely because the quote is stale. |
| Increased collection | Require a new authorization bound to the new revision and amount. |
| Reduced collection | Replace/cancel only the remaining schedule; preserve captured payment history. |
| Cancelled/replaced schedule | Mark the old operation superseded with reason and replacement identity. |
| Reconciliation exception | Quarantine the operation, preserve receivable/payment evidence, and require authorized review. |
| Provider timeout | Keep the same operation identity and reconcile provider state before retry. |
| Overpayment | No collection and no automatic refund or credit. |

No legitimate captured payment may be discarded because an amendment quote became stale. Its ledger event changes the payment-state fingerprint and invalidates the old preview for future commit.

## 8. Atomic financial commit

The canonical database transaction must lock and update, in deterministic order:

1. tenant-scoped amendment and revision;
2. booking and booking revision;
3. affected inventory resources and temporary holds;
4. original invoice and immutable adjustment invoice/lines;
5. tax snapshot and immutable line allocations;
6. payment allocation and reconciliation rows;
7. scheduled-payment operation and replacement schedule;
8. lifecycle event and audit records.

The transaction must verify the current fingerprint, acceptance, booking revision, tax expiry, inventory capacity, payment reconciliation state, and authorization state before changing any durable financial state. It must increment the booking revision once and mark the amendment committed with one idempotent result.

Stripe and tax-provider calls remain outside the database transaction. Before calling a provider, persist a provider-operation/outbox identity. Provider success is recorded by exact provider account, object identity, amount, currency, amendment revision, and idempotency key. A database failure after provider success enters `recovery_required`; recovery deterministically completes the same operation or performs an explicitly approved compensating provider action. It never creates a second charge, silent credit, automatic refund, historical payment repair, or unapplied-credit double count.

## 9. Preserved product policies

The Phase 2A policies remain approved:

- #9A keep-original-price rescheduling remains the default and unchanged.
- Preview TTL: 15 minutes.
- Acceptance and temporary-hold TTL: 30 minutes.
- Owner/admin-only custom pricing.
- Custom pricing may adjust rental, delivery, setup, teardown, and discounts; tax remains authoritative.
- Acceptance is required for price increases, custom pricing, and material changes.
- Owners/admins may record staff acceptance with actor, method, reason, timestamp, and exact revision.
- Increased automatic collection requires renewed customer authorization.
- Overpayments require manual resolution; no automatic refund or transferable credit.
- Previously refunded bookings require manual financial review.
- Invoice adjustments are immutable, versioned, tax-allocated, and linked to the original invoice.
- Provider recovery is automated and idempotent before authorized finance/admin review.
- Existing staged item-amendment and Smart Upsell flows remain compatible and are not silently converted to the new financial commit path.

## 10. Implementation plan

### PR 1 — Persistent lifecycle and acceptance contract

Database transition function, immutable amendment revisions, acceptance records, capability checks, tenant-scoped RLS, legal transition constraints, optimistic booking-revision checks, and idempotent transition/recovery claims. No quote mutation, payment, invoice adjustment, tax-provider call, inventory replacement, or schedule mutation.

Acceptance: PostgreSQL 17 integration tests for legal/illegal transitions, recovery restrictions, stale revisions, tenant isolation, duplicate requests, expiry, replay, and legacy staged/Smart Upsell statuses.

### PR 2 — Authoritative amendment quote and tax adapter

Compose existing rental/date/discount/delivery/setup/teardown services and add the amendment-specific tax wrapper and immutable financial snapshot. No commit or provider payment.

Acceptance: cent-level invariants, complete line allocations, tax jurisdiction/address/exemption/configuration, provider calculation ID and expiry, failure-closed behavior, deterministic financial fingerprint, and #9A compatibility.

### PR 3 — Adjustment invoice and payment-ledger reconciliation

Persist immutable adjustment invoices, line/tax allocations, net-payment/refund reconciliation, overpayment/manual-review state, and payment-allocation identity. No automatic collection.

Acceptance: original invoices/payments/refunds unchanged, no double counting, previously refunded/manual-review cases, duplicate retries, and reconciliation exceptions.

### PR 4 — Revision-aware schedules and webhook guards

Bind schedule/payment operations to amendment revision, amount, fingerprint, authorization version, and provider identity. Add stale-worker, in-flight-payment, late-webhook, superseded-schedule, timeout, quarantine, and renewed-authorization behavior.

Acceptance: disposable PostgreSQL plus Stripe test-mode provider fakes; no duplicate charges; legitimate late payments retained; stale revisions never create provider calls.

### PR 5 — Inventory replacement and atomic financial commit

Add deterministic inventory holds, replacement reservation transaction, adjustment commit, schedule replacement, lifecycle event, and provider outbox/recovery worker.

Acceptance: concurrent amendments, inventory races, commit rollback, provider success/database failure recovery, idempotent replay, no original-reservation release before replacement durability, and no financial mutation on preview.

### PR 6 — Web/owner workflow and assisted acceptance

Expose server-authoritative preview, accept, commit, and recovery-review APIs. Add owner/admin custom-pricing workflow and customer acceptance without client financial authority.

Acceptance: tenant isolation, authorization matrix, acceptance replay/expiry, exact fingerprint binding, accessibility, and browser tests in disposable/staging data.

### PR 7 — Mobile consumer and production gates

Add mobile consumption of the shared server contract, observability, reconciliation dashboards, migration rehearsal, staging acceptance, and production lock/backup/rollback gates.

Acceptance: web/mobile parity, full regression suite, #9A, staged amendments, Smart Upsells, booking management, tax, scheduled-payment, and production-shaped PostgreSQL integration.

Every PR must remain documentation/implementation scoped to its contract. No historical ledger repair, unrelated migration, customer-data mutation, charge, refund, merge, or deployment is part of this plan.

## 11. Open questions and true blockers

1. Confirm the exact #8 production tax registration, jurisdiction, tax-code, exemption, and address-source records that Phase 3 may snapshot; code availability alone is not operational readiness.
2. Confirm #117’s production scheduled-payment operation schema and webhook ownership, then add revision/fingerprint identity without breaking existing automatic-payment reconciliation.
3. Define the booking revision source and increment ownership across #9A, staged item amendments, Smart Upsells, and future financial amendments.
4. Define the exact owner/admin capability for staff-recorded acceptance and recovery resolution.
5. Define adjustment-invoice semantics for reductions and overpayments while preserving the approved no-automatic-refund policy.
6. Define provider outbox retention, reconciliation cadence, and authorized manual-review workflow.
7. Provide an approved disposable connected Stripe test account and production-shaped staging environment for provider and concurrency tests.

Until these are resolved, the first financial quote/commit PR is NO-GO. The limited lifecycle/acceptance persistence PR may proceed only after independent contract approval and only with the scope restrictions stated above.

## 12. Readiness handoff

Phase 2C remains accepted and production-applied. Jira #9B remains open and P1. Jira #9A and #99 remain unchanged. This document does not authorize Phase 3 implementation, production migration, deployment, payment, refund, scheduled-payment mutation, or invoice adjustment.
