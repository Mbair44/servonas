# Jira #99 next four-booking evidence review

Review-only preparation for bookings **#44, #103, #112, and #120**. Do not run a repair transaction or production mutation from this document.

## Evidence package required per booking

Collect one approved record per booking using the same tenant-scoped target shape accepted by `scripts/generate_issue99_production_sql.sh`, but do not assume `payment_type = 'deposit'`. The reviewer must establish the correct canonical payment classification from evidence before any future repair is generated.

- booking and job IDs, tenant ID, customer ID, booking/job lifecycle, and complete preflight snapshot;
- saved Stripe customer and payment-method IDs;
- exact Stripe account, PaymentIntent, checkout-session, Charge, and processed webhook IDs;
- gross, processing fee, platform fee, net, refund state, and authoritative timestamp evidence;
- whether the payment is a deposit, balance/final payment, or another supported canonical payment type;
- confirmation that no canonical payment, matching attempt, active operation, or prior repair audit exists.

## Review gates

1. Compare every supplied snapshot field against a fresh tenant-scoped production preflight.
2. Confirm exact webhook identity and successful processed status.
3. Confirm exact Stripe Charge/PaymentIntent identity and zero refunds.
4. Determine and document the payment classification from evidence; do not copy the eight-booking batch's deposit classification.
5. Reconcile the expected canonical RPC arguments and fee arithmetic without executing them.
6. Produce a separate approved JSON attachment only after all four records pass review.

The existing eight-target shared body remains the tested implementation for the completed batch. This four-booking review must not be converted into executable repair SQL until the target count, transaction scope, classification, and acceptance criteria are explicitly defined and tested. No production write, charge, refund, migration, webhook replay, or notification is authorized.
