# Jira #39 paid setup amendment review

The tenant-scoped application route requires `TICKET39_AMENDMENT_COMMIT_ENABLED=true` plus a separate gate for the booking's locked financial path. `TICKET39_UNPAID_AMENDMENT_COMMIT_ENABLED=true` enables only unpaid execution; `TICKET39_PAID_AMENDMENT_COMMIT_ENABLED=true` is required for paid execution. All gates default to disabled. `TICKET39_REFUND_EXECUTION_ENABLED` and `TICKET39_REFUND_DISPATCH_ENABLED` remain disabled.

## Atomic financial evidence

`commit_ticket39_paid_setup_amendment` takes the shared booking financial lock and rereads the exact accepted revision, owner/admin membership, original and revised tax snapshots, payment ledger, pending payment/refund work, booking balances, and invoice. It rejects stale or expired proposals, unapproved changes, prior refunds, scheduled automatic collection increases, and inconsistent totals. One transaction updates the booking obligation and versioned tax snapshot, then inserts financial, invoice-adjustment, fulfillment, revision-event, and activity evidence. The original invoice header, invoice lines, and payment rows remain intact. A unique revision key and committed-state retry return prevent duplicate execution. Subsequent amendments follow the invoice adjustment chain.

An increase creates a new outstanding balance, not a charge. A decrease consumes unpaid balance first; any excess is recorded as `collected_overpayment_cents`, not a refund or transferable credit. The customer acceptance fingerprint and staff-recorded reason are required for each paid change. A booking with scheduled automatic balance collection or an existing final-payment authorization rejects an increase until a renewed authorization flow is implemented; the customer can pay a revised balance through the existing manage-booking payment flow. The unpaid RPC also rejects an initiated checkout or pending payment while holding the booking lock.

## Jira #8 recognition boundary

The original `taxLifecycle` object must be identical in the accepted and revised snapshots. Jira #8's final-payment recognition trigger runs after the booking update and after the revision reaches `committed`. Its `enqueue_final_booking_tax` check requires `taxLifecycle.taxCents + committed tax adjustments = booking.tax_cents`; the payment ledger must also satisfy `forward_tax_booking_fully_paid`. A partial payment does not recognize the revised obligation. No Jira #39 path calls Stripe Tax or rewrites the original accepted calculation.

Automatic-tax paid amendments remain blocked by the paid RPC until a separately recorded, accepted tax transaction can be linked to the amendment and the Jira #8 policy is approved and activated. The Jira #8 lifecycle job tables and worker remain the single tax recording infrastructure. The Jira #39 RPC does not bypass their checks or mark a tax job posted.

## Jira #116 refund handoff

The immutable `booking_amendment_invoice_adjustments` row identifies the revision, original invoice, original/revised totals and balances, gross/net collection, overpayment, and both accepted tax snapshots. The latest overpayment is visible on the owner/admin Jira #116 refund-review page. It is evidence for a later owner-approved resolution, not authorization to refund. Jira #116's review requires allocation to a specific successful payment and tax lines. That allocation has not yet been automated for amendment overpayments; owners must review the recorded overpayment and initiate the existing refund-review flow manually. A `payment_refunds` row and any tax reversal require the separate #116 approval and execution policy. Missing or multi-transaction tax allocation stays in manual review. Do not infer a proportional tax refund from the overpayment amount.

## Required release proof

Run the exact-bundle PostgreSQL CI rehearsal, including `scripts/test-jira39-invoiced-amendment.sql` and `scripts/test-jira39-paid-amendment.sql`; review any failures against current main. Unpaid execution needs owner approval after native PostgreSQL, customer payment concurrency, and draft invoice acceptance. Paid execution additionally needs automatic-tax transaction recording and renewed card authorization acceptance. Refund execution remains separately gated under #116. No production migration or financial execution is part of this candidate.
