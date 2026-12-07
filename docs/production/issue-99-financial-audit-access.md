# Issue #99 production audit access

This release preparation did not access or modify production data. A production audit of reservation #117 requires temporary, read-only access to the following evidence sources:

1. Supabase/PostgreSQL: a read-only database role scoped to the production project, with access to `businesses`, `bookings`, `booking_change_audit`, `payments`, `payment_refunds`, `payment_webhook_events`, `invoices`, `invoice_line_items`, `invoice_fees`, `invoice_events`, `payment_attempts`, `job_communication_events`, `billing_audit_events`, `platform_payment_allocations`, and `platform_fee_reservations`. The role must not have `INSERT`, `UPDATE`, `DELETE`, DDL, RPC execution, or migration privileges.
2. Stripe Connect: a read-only restricted key plus the Copper State Bounce connected-account ID. It must permit retrieval of payment intents, charges, refunds, checkout sessions, and receipt URLs only. The audit must compare the deposit and final-payment intent/charge IDs, amounts, currencies, status, timestamps, and webhook event IDs.
3. Twilio: read-only message-log access for the business sender and Olivia Schroeder’s normalized recipient number, including message SID, body metadata or template key, status, timestamps, and idempotency/source ID. No send permission is required.
4. Production application observability: read-only Vercel/runtime logs and deployment metadata for the webhook, customer-balance fulfillment, receipt, portal, and SMS paths around December 6, 2026 11:10 AM Arizona time.
5. Customer-facing links: the reservation receipt token and manage-booking token, supplied by the business owner or retrieved through an authorized read-only booking lookup. Tokens must not be regenerated or revoked.

The audit should be run in a transaction or consistent snapshot and should return only booking number, business ID, customer ID, payment references, amounts, statuses, timestamps, and reconciliation deltas. It must not call payment/refund APIs that create side effects, send notifications, rotate tokens, or invoke financial RPCs.

Scope query categories:

- Reservation #117: booking totals, net paid (`amount_paid_cents - refunded_cents`), stored balance, booking-change audit, payment rows, invoice allocations, webhook receipt rows, and communication events.
- Stripe reconciliation: all intents/charges/refunds linked by metadata, checkout session, payment intent, or charge ID; confirm successful captured amount equals the persisted payment amount.
- Cross-booking scope: all rental bookings for Copper State Bounce whose successful payment evidence is newer than the last booking aggregate update, whose net paid differs from the booking aggregate, whose stored balance differs from `max(0, total - net paid)`, or whose payment webhook/communication event is duplicated or failed.
- Duplicate-payment risk: all confirmed/paid/completed bookings with authoritative net balance zero but a positive stored balance, an active balance-payment token, a pending balance attempt, or a scheduled charge.

Production reconciliation, repair, migration, resend, charge, refund, or deployment requires a separate approval after this read-only evidence is reviewed.
