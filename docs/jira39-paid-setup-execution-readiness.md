# Jira #39 paid setup amendment execution readiness

This candidate adds a read-only payment plan. It does not wire paid commits, alter the existing unpaid commit, issue refunds, or change financial gates. The existing owner-approved #9B policy applies: material setup changes require exact-revision acceptance; increased automatic collection requires renewed customer authorization; overpayments and previous refunds require manual financial review; historical invoices and payments remain immutable.

## Existing boundaries

- `commit_ticket39_unpaid_setup_amendment` accepts only an unpaid `pending_payment` booking. It locks the booking, revision, snapshot and draft invoice, verifies acceptance and expiry, reconciles changed setup tax and draft invoice lines, and returns idempotently for an already committed revision.
- The lower-level `commit_booking_amendment_setup_derived` computes net collection from job-linked payments and pending refund claims under the shared booking lock. It is not an enabled paid execution path. The current unpaid wrapper rejects collected payments before calling it.
- `TICKET39_AMENDMENT_COMMIT_ENABLED`, `TICKET39_REFUND_EXECUTION_ENABLED`, and `TICKET39_REFUND_DISPATCH_ENABLED` remain the release controls. This candidate changes none of them.

## Paid commit requirements before activation

1. Under the same booking financial lock, reread the accepted original and proposed tax snapshots, booking revision, active payment operations, payment ledger, refund claims and invoice state. Match original gross paid, refunded and outstanding amounts to the accepted snapshot. Reject any concurrent payment, refund, stale acceptance, tenant mismatch or duplicate execution.
2. Record the Jira #8 authoritative tax transaction for changed taxable components, with a recoverable idempotency identity. Do not commit a paid amendment against a tax calculation that has not completed the required transaction-recording lifecycle.
3. Persist the revised booking obligation, versioned tax snapshot, adjustment, activity and payment balance atomically. Keep original payment rows and historical invoice lines. For a paid/sent invoice, create a linked versioned debit or credit adjustment rather than rewriting the finalized invoice. A draft invoice may use the existing unpaid reconciliation only while its paid and refunded amounts remain zero.
4. For an increase, bind customer acceptance to the exact revision and obtain renewed collection authorization before any automatic charge. Distinguish the new incremental amount from the original unpaid balance. A failed collection must leave the original booking obligation intact or enter an explicit recoverable state.
5. For a reduction, apply it to unpaid balance first. Record any excess as an overpayment requiring manual resolution. Do not create an automatic refund or transferable credit. Previously refunded bookings require manual financial review. Jira #116 must verify any later refund claim, allocation and provider recovery before its execution gates change.
6. Rehearse partial and full payment, setup addition/removal, concurrent payment and refund, expired and replayed acceptance, duplicate commit, tenant isolation, immutable invoice adjustments and provider failure in the exact-bundle PostgreSQL environment.

The read-only `preparePaidSetupAmendmentPlan` contract computes amounts and classifications for these cases and fails closed on inconsistent evidence. It is not an authorization or commit result. No new migration is included in this candidate; a separate reviewed migration and route integration are required for paid execution.
