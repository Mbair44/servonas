# P0 commercial launch release gate

Status: Stripe sandbox hosted checkout and fee acceptance evidence is recorded in [Phase E.1 acceptance](p0-phase-e1-acceptance.md). Production release remains **NO-GO** pending owner authorization, live configuration verification and real email delivery acceptance. No live configuration or customer data is changed by this candidate.

## Policy and entitlement matrix

Starter $0 indefinitely, Growth $50/month, Scale $150/month. Eligible first-time paid-plan customers can receive a 30-day trial with a payment method. The trial waives subscription charges only. Eligible online payments incur 3%, capped at $99 per business billing cycle, including during trials. Stripe processing fees are separate. Cash/check are excluded. Existing grandfathered terms and Copper State Bounce remain unchanged.

| Capability | Starter | Growth | Scale |
|---|---|---|---|
| Manual bookings | 10/cycle | Unlimited | Unlimited |
| Core operations, online bookings, email, mobile, basic employees, invitations and basic permissions | Yes | Yes | Yes |
| Website templates / revision retention | 2 / 5 | 5 / 25 | 5 / 100 |
| SMS/MMS/voice, Smart Upsells, fleet routing, timekeeping, AI assistant, marketing integrations | No | Yes | Yes |
| Locations, advanced reporting, custom roles, advanced marketing analytics | No | No | Yes |
| CSV inventory/customer imports | Yes | Yes | Yes |
| AI-assisted imports | No | Yes | Yes |

Capabilities do not imply provider readiness, consent, or unrestricted AI usage. Historical records and published premium websites remain accessible after downgrade. Preserve explicit complimentary and administrative controls and suspension precedence.

## Stripe configuration checklist for Matthew

Read-only dashboard inspection of the visible live Servonas LLC catalog found Servonas Initial Setup ($50 one-time) and Servonas ($30/month); neither is the requested monthly mapping. The visible webhook destinations included the connected-account endpoint and a root endpoint. The dedicated subscription endpoint was not visible. No secret values were inspected or copied. Verify the account and sandbox selection independently before configuring anything.

1. In the dedicated Servonas platform test sandbox, inspect existing products and recurring USD prices first. If absent, obtain approval to create Growth $50/month and Scale $150/month. Starter has no Stripe price. Repeat separately for live only after approval. Never reuse a one-time price or a connected merchant's price.
2. Set server-only STRIPE_SECRET_KEY, STRIPE_SERVONAS_BILLING_MODE (test or live), STRIPE_SERVONAS_BILLING_ACCOUNT_ID, STRIPE_SERVONAS_GROWTH_PRICE_ID and STRIPE_SERVONAS_SCALE_PRICE_ID to matching values for that environment. Verify the key's account, price active status, recurring interval month x 1, USD, amount, livemode and product ownership. Never put keys in client variables.
3. Populate servonas_subscription_plan_prices for the matching Stripe price IDs with plan_key growth/scale and active true through an authorized, audited operator procedure. Do not activate prices from different modes in a shared environment. No live changes are authorized here.
4. Configure a platform webhook at /api/stripe/subscription-webhook for checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed. Store that endpoint's signing secret as STRIPE_SUBSCRIPTION_WEBHOOK_SECRET in the matching environment. Use signed delivery and verify retries. The separate connected-account endpoint /api/stripe/webhook needs its own secret and existing Connect events including payment_intent.succeeded, payment_intent.canceled, checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed and charge.refunded. Verify all event handlers and existing event subscriptions before editing.
5. Configure the billing portal for payment-method updates, invoices and cancellation at period end. Disable independent portal plan changes that bypass the app's scheduling policy. Verify proration on upgrades and scheduled downgrade at renewal in the sandbox.
6. For isolated fee tests only, set SERVONAS_PLATFORM_FEE_TEST_MODE=true with a test key and billing mode test. Live collection additionally requires SERVONAS_PLATFORM_FEE_LIVE_MODE=true and a pinned live account ID; leave it off without separate approval. Review per-business pricing profiles and fee-payer/Connect controller settings. Do not opt Copper State Bounce into new fee rules.
7. Billing notifications default off. For isolated tests set SERVONAS_BILLING_NOTIFICATIONS_ENABLED=true, SERVONAS_BILLING_NOTIFICATION_MODE=test, SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT to an authorized test inbox, SERVONAS_BILLING_NOTIFICATIONS_SINCE to the test start time, and configure RESEND_API_KEY and EMAIL_FROM securely. Live mode additionally needs an authorized SERVONAS_BILLING_ADMIN_EMAIL. Review queue cutoff, provider idempotency, Stripe email settings and suppression before authorizing live delivery.

## Provider acceptance

Use an isolated Supabase database, sandbox Stripe platform, test connected account and authorized inbox. Test Starter without Stripe, both paid trials with required payment methods, repeat-trial denial, successful/failed first invoices, abandoned and concurrent checkout, proration and scheduled downgrade, cancellation/reversal, failed renewal and recovery, trial/grace expiration, complimentary overrides and suspension. Use test clocks on sandbox customers where supported. Replay signed webhook events and retry failed processing. Check actual Stripe invoices, subscriptions, application fees and ledger entries against entitlements.

Run deposits, balances, full and staff-assisted payments, partial/full refunds and concurrent cap reservations. Verify $100 -> $3, $1 remaining -> $1, cap reached -> $0, $3,300 and $5,000 -> at most $99, failed attempts released, cycle rollover and no cap reset on plan changes or trial conversion. Confirm manual payments excluded and grandfathered policies unchanged. Validate notification timing, suppression and replay with test recipients only. Confirm web/mobile refresh and account isolation. Test clocks and external delivery require separate provider access.

## Migration manifest and rollout

Apply only after approval, in timestamp order, accounting for any already-applied migrations by effective definitions rather than replaying them:

1. 20261221221314_stripe_payment_integrity.sql
2. 20261222000000_p0_feature_tier_enforcement.sql
3. 20261222000100_p0_approved_tier_assignments.sql
4. 20261222000200_p0_platform_access_management.sql
5. 20261222000300_p0_subscription_lifecycle.sql
6. 20261222005534_p0_commercial_launch.sql

Confirm existing schema, production ledger, table sizes, long transactions and effective RPC grants first. DDL takes locks on affected tables; the commercial migration adds a nullable column, new tables, triggers and function replacements. Earlier migrations include policy/trigger changes across tables. Rehearse lock duration on a representative copy, use a short lock timeout and a maintenance window if needed. No production timing is asserted. Deploy backward-compatible schema before code that needs it; keep fee collection and notifications disabled. Verify RPC definitions, grants and RLS before enabling new behavior. Configure sandbox first, then separately approve live configuration and activation. Do not assume deployment alone enables collection.

If a migration fails, stop and inspect the transaction and effective schema. If application rollback is needed, retain additive schema, disable newly enabled worker/fee flags and roll back to the prior application. Reconcile any Stripe operations already initiated from signed provider records; never reverse customer financial data by dropping tables. Scheduled downgrade failures can require a reviewed Stripe schedule/DB reconciliation. Verify CSB checkout, access, pricing, communications and historical records after release.
