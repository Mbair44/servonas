# Phase E.1 sandbox acceptance and live configuration checklist

## Acceptance evidence

Validated application candidate `add7720ada9975877208df5ef5ef49f9a209957b`, [draft PR #1223](https://github.com/Mbair44/servonas/pull/1223), [successful CI](https://github.com/Mbair44/servonas/actions/runs/51068809722).

Matthew reported physically completing both fresh Stripe-hosted sandbox checkouts. Each returned to the correct authenticated workspace with the green “Growth trial confirmed.” or “Scale trial confirmed.” banner.

Read-only Stripe and disposable Supabase verification confirmed:

| | Growth | Scale |
|---|---|---|
| Stripe subscription | `sub_1UpTK7F7jwgGjtGgYn28U46h` | `sub_1UpTMoF7jwgGjtGgdvf5Vila` |
| Status / effective plan / pricing profile | trialing / Growth / Growth | trialing / Scale / Scale |
| Trial duration | 30 days | 30 days |
| Trial ends (UTC) | 2027-01-21 13:41:51 | 2027-01-21 13:44:38 |
| First expected monthly charge | $50 USD | $150 USD |
| Stripe invoice preview | $50 USD | $150 USD |
| Subscriptions for customer | 1 | 1 |
| Cross-workspace access | Denied | Denied |

The database trial end matches Stripe. The expected charge date is the trial end; the invoice preview's next payment attempt is one hour later in both cases. Actual collection depends on Stripe and payment success.

Each workspace had applied receipts for `checkout.session.completed`, `customer.subscription.created` and `invoice.paid`, each with one attempt and an applied timestamp. The event IDs matched Stripe sandbox events. The webhook handler verifies signatures before acquiring a receipt. No manual event replay was performed for these two checkouts. The invoice event during the trial does not establish that a paid monthly invoice has been collected.

The authenticated web capability evaluator allowed manual bookings and SMS for both plans. It denied multi-location and advanced reporting for Growth and allowed both for Scale. The authenticated mobile subscription endpoints returned the expected plans and rejected the other workspace with HTTP 403. The native mobile UI was not separately exercised in this final check. One initial Scale evaluation failed locally; the focused retry passed.

Earlier sandbox fee evidence includes $99 in application fees and successful $40 and $60 refunds with $3 platform-fee refund reconciliation. The CI run passed 60 native assertions, eight independent serialization-retry sessions, 24 concurrent fee reservations, 38 focused tests, web/mobile TypeScript and ESLint.

## Billing email acceptance

The disposable outbox generated one trial-start notice per workspace. A capture-only transport verified test-recipient redirection, distinct idempotency keys, one successful send, one simulated failure, delayed retry, and reuse of the failed notice's key on retry. An immediate repeat sent nothing. No external email was sent. Real Resend delivery remains unverified because this environment has no Resend key, sender or approved test inbox configured. Configure those securely in an isolated environment before accepting real delivery.

## Live Stripe checklist for Matthew

These are preparation steps requiring separate owner approval. No live settings were changed during this acceptance.

1. Verify the Servonas platform Stripe account identity and existing live catalog. Preserve the existing $50 one-time setup and $30 monthly products. Reuse matching active recurring USD monthly prices for Growth $50 and Scale $150 if present. Create only after explicit approval if absent. Starter needs no price.
2. In the approved production secret store, verify `STRIPE_SECRET_KEY` belongs to the pinned platform account. Set `STRIPE_SERVONAS_BILLING_MODE=live`, `STRIPE_SERVONAS_BILLING_ACCOUNT_ID`, `STRIPE_SERVONAS_GROWTH_PRICE_ID` and `STRIPE_SERVONAS_SCALE_PRICE_ID` to matching live values. Confirm product ownership, active status, currency, amount and monthly interval. Never expose keys to the browser or logs. Verify compatibility with existing Connect operations before changing any shared key.
3. Map the two live price IDs in `servonas_subscription_plan_prices` to `growth` and `scale` with `active=true` only through an approved, audited database change. Check that no test price is active in production.
4. Configure the platform endpoint `/api/stripe/subscription-webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`. Store its signing secret as `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET`. Verify signed delivery, retry and applied receipts. Preserve the separate Connect endpoint and its `STRIPE_CONNECT_WEBHOOK_SECRET` / `STRIPE_WEBHOOK_SECRET` configuration.
5. Verify the Stripe customer portal allows payment-method and invoice access and period-end cancellation. Keep plan changes in the app so upgrades invoice proration and downgrades are scheduled. Confirm first-time trial eligibility, payment-method collection and seven-day failed-payment grace in sandbox.
6. Leave `SERVONAS_PLATFORM_FEE_LIVE_MODE` off until separately authorized. Review fee-payer and existing pricing profiles, the 3%/$99 cap, refunds and cycle anchor behavior. Preserve Copper State Bounce's Pilot access, pricing and communications.
7. Enable `SERVONAS_SUBSCRIPTION_BILLING_ENABLED` only after schema, mappings, endpoint and rollback checks pass and the owner approves. Keep billing notifications disabled until isolated provider delivery passes. For testing, use `SERVONAS_BILLING_NOTIFICATIONS_ENABLED=true`, `SERVONAS_BILLING_NOTIFICATION_MODE=test`, an approved `SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT`, a fresh `SERVONAS_BILLING_NOTIFICATIONS_SINCE` cutoff, and securely configured `RESEND_API_KEY` and `EMAIL_FROM`. Live mode additionally requires an approved `SERVONAS_BILLING_ADMIN_EMAIL`. Coordinate Stripe email settings to prevent duplicate messages.
8. Follow the [migration and recovery sequence](p0-commercial-launch.md#migration-manifest-and-rollout) in the main release document. Verify actual schema and grants first, and obtain separate release authorization before any production migration, deployment or financial activation.

**Release recommendation** — Hosted checkout and native engineering gates passed. Production remains NO-GO until live configuration, real isolated email delivery and owner release authorization are complete.
