# Jira #116: refund management candidate

Baseline: origin/main f591e1f6 (Jira #8 lifecycle and #39 paid amendment infrastructure). Local review only.

## Discovery

- `payment_refunds`, invoice reconciliation and Stripe webhook events already exist. The old admin key endpoint bypassed the ledger and connected-account scope; this candidate disables it.
- #39 owns the booking financial lock and amendment refund intents. Its claim now routes intents to manual review; the commit endpoint no longer dispatches refunds.
- #8 owns the forward tax jobs, original line evidence, reversal adapter and posting worker. The existing policy recognizes tax at final payment for opted-in bookings. Before recognition, the request retains accepted line evidence and binds it to the matching original job when it is created.

## Implementation plan and candidate

1. Open Revenue Reconciliation → Refund review for a booking. Select an original Stripe payment, inspect captured/refunded/reserved amounts, enter a reason and confirm. A full request uses the available amount; a partial request uses fewer cents.
2. The owner/admin RPC checks tenant ownership, takes the shared booking lock and locks the payment. It reserves capacity in the existing refund ledger and records an idempotent review and audit event. Approval and withdrawal require separate confirmation. #39 intents can be linked explicitly.
3. Enter the original #8 transaction and exact line amounts and tax, plus any amount outside those lines. The SQL checks line capacity and total. For an unposted original, keep the approved allocation until #8 posts. The existing tax cron then passes successful refunds to the #8 allocation adapter.
4. The service-only reconciliation function records verified provider outcomes, updates payment/invoice/booking balances and emits audit events. The webhook checks the connected account, payment intent and amount. A disabled worker contains the provider integration and durable claim/retry boundary for later review.
5. Review the migration and operational rollout separately. The worker has a hardcoded disabled gate and no dispatch route. Approval does not enable it. No live refunds or provider calls were made.

## SQL for review

`supabase/migrations/20261216130000_jira116_refund_review.sql` is the forward migration. It depends on #8 and #39 migrations already present on the baseline. Review the shared #39 claim replacement, refund protection trigger, ledger limit and service-only claim functions before any deployment. No SQL was applied to a remote database.

## Limits and rollout checks

- Requests cover booking-linked Stripe payments. Existing invoice-only refunds retain their prior flow. Historical taxable bookings without #8 evidence require accounting review; the candidate does not infer tax or backfill transactions.
- A request selects one original tax transaction. Split refunds spanning multiple transactions require separate requests or accounting review. Zero-tax amounts outside a transaction can be recorded as non-tax amounts when no tax job exists.
- Validate invoice-linked bookings, Stripe event ordering and real concurrent transactions in a staging database. PGlite exercises SQL behavior sequentially and does not establish production lock behavior.
- A provider outcome after the 23-hour retry window needs manual reconciliation. Processing or unknown requests cannot be withdrawn after a provider claim. Existing #39 unknown or processing intents require separate review.
- Before any financial execution, obtain approval, review provider account readiness and operational recovery, and make a separately reviewed change to the disabled worker gate and dispatch wiring. This candidate does not schedule refund dispatch.
