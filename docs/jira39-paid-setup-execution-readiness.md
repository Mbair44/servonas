# Jira #39 paid setup amendment review

The paid commit RPC is selected by the tenant-scoped application route only when the existing `TICKET39_AMENDMENT_COMMIT_ENABLED` gate is enabled. The gate remains disabled. `TICKET39_REFUND_EXECUTION_ENABLED` and `TICKET39_REFUND_DISPATCH_ENABLED` remain disabled. Copper State Bounce's package restriction remains unchanged.

## Atomic financial evidence

`commit_ticket39_paid_setup_amendment` takes the shared booking financial lock and rereads the exact accepted revision, owner/admin membership, original and revised tax snapshots, payment ledger, pending payment/refund work, booking balances, and invoice. It rejects stale or expired proposals, unapproved changes, prior refunds, scheduled automatic collection increases, and inconsistent totals. One transaction updates the booking obligation and versioned tax snapshot, then inserts financial, invoice-adjustment, fulfillment, revision-event, and activity evidence. The original invoice header, invoice lines, and payment rows remain intact. A unique revision key and committed-state retry return prevent duplicate execution. Subsequent amendments follow the invoice adjustment chain.

An increase creates a new outstanding balance, not a charge. A decrease consumes unpaid balance first; any excess is recorded as `collected_overpayment_cents`, not a refund or transferable credit. The customer acceptance fingerprint and staff-recorded reason are required for each paid change.

## Jira #8 recognition boundary

The original `taxLifecycle` object must be identical in the accepted and revised snapshots. Jira #8's final-payment recognition trigger runs after the booking update and after the revision reaches `committed`. Its `enqueue_final_booking_tax` check requires `taxLifecycle.taxCents + committed tax adjustments = booking.tax_cents`; the payment ledger must also satisfy `forward_tax_booking_fully_paid`. A partial payment does not recognize the revised obligation. No Jira #39 path calls Stripe Tax or rewrites the original accepted calculation.

Automatic-tax paid amendments remain blocked by the paid RPC until a separately recorded, accepted tax transaction can be linked to the amendment and the Jira #8 policy is approved and activated. The Jira #8 lifecycle job tables and worker remain the single tax recording infrastructure. The Jira #39 RPC does not bypass their checks or mark a tax job posted.

## Jira #116 refund handoff

The immutable `booking_amendment_invoice_adjustments` row identifies the revision, original invoice, original/revised totals and balances, gross/net collection, overpayment, and both accepted tax snapshots. It is evidence for a later owner-approved resolution, not authorization to refund. Jira #116 must select a specific successful payment and amount, preserve its existing claim/recovery/idempotency controls, and create a `payment_refunds` record only after the refund policy approves execution. For a succeeded refund on a forward-tax booking, use the shared `allocateSuccessfulRefundTax` adapter in `lib/taxLifecycle/refundAllocation.ts` with exact original posted job, line references, line amounts/taxes, and non-tax amount. The SQL `allocate_forward_tax_refund` checks ownership, original posted transaction, cumulative line capacity, and the refund total. Missing or multi-transaction allocation stays in manual review. Do not infer a proportional tax refund from the overpayment amount.

## Required release proof

Run the exact-bundle PostgreSQL CI rehearsal, including `scripts/test-jira39-paid-amendment.sql`; review any failures against current main. Confirm the three financial gates remain disabled until tax-advisor approval, Jira #8 transaction recording for paid automatic-tax amendments, and Jira #116 refund controls are accepted. No production migration or financial execution is part of this candidate.
