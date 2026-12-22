# P0 subscription lifecycle and release preparation

## Read-only production reconciliation

The owner identifies Copper State Bounce as the only actual customer. Preserve its Pilot grant without expiration, legacy pricing and communications configuration indefinitely. No production records were changed. Dates below are UTC and reflect the read-only snapshot; activity is the latest available business/booking activity, with owner sign-in noted separately. Classification is an inference except where the owner has clarified it.

| Business | Registered | Activity / owner sign-in | Current evidence | Treatment |
| --- | --- | --- | --- | --- |
| ABC Inflatables | Aug 1, 2026 | None / Aug 1 | 1 member, 0 bookings or inventory; Pilot ended Aug 31; legacy profile, no subscription or communications | Likely unused; resolve expired Pilot to Starter |
| Big Pest | Jul 30 | None / Jul 24 (before workspace creation) | 1 member, 0 bookings or inventory; Pilot ended Aug 29; legacy profile, no subscription or communications | Likely unused; Starter fallback |
| Pest Intentions Pest Control | Jul 31 | None / Jul 31 | 1 member, 0 bookings or inventory; Pilot ended Aug 30; legacy profile, no subscription or communications | Likely unused; Starter fallback |
| mbair | Jul 21 | Sep 5 / Dec 21 | 2 members, 0 bookings or inventory; Pilot ended Aug 26; legacy profile, trialing, Twilio enabled without active provisioning record | Likely internal, not verified; preserve explicit internal or complimentary grants only, otherwise Starter fallback |
| Junk Devils | Aug 27 | None / none | 0 members, 0 bookings or inventory; Pilot designation, no entitlement, legacy profile, no subscription or communications | Possibly abandoned; do not invent a grant or delete data |
| Copper State Bounce | Aug 5 | Dec 21 / Dec 21 | 175 bookings, 16 inventory, 11 members; indefinite active Pilot, legacy pricing, no platform subscription, communications enabled and active | Actual customer; preserve all access, pricing and provider configuration |

Dates without years in the table are 2026. Absence of activity is not proof of abandonment. The lifecycle change resolves expired Pilot records without rewriting them or their pricing; explicitly internal-test workspaces and administrative grants retain their existing precedence. No individual review is a release blocker.

## Lifecycle and safeguards

Verified Stripe payment or an eligible trial is required for paid access. Server reconciliation reads fresh Stripe state, checks platform account, mode, price, customer and workspace, and atomically updates access and billing records under a version lock. Webhook receipts remain retryable until synchronization completes. A scheduled cancellation keeps access through the paid period; the canceled event restores Starter. Trial and seven-day failed-payment grace expire at request time. Recovery can restore a verified plan. Administrative suspension and explicit grants take precedence. Existing records and published sites remain intact.

A downgrade to Growth can use the already-paid current period, with the recorded invoice checked on later reconciliation. Upgrades cannot use that evidence. The current Stripe change uses create_prorations, which can defer invoicing; until a qualifying paid invoice is verified, access may remain at the previous tier. The current plan change is immediate at Stripe. Owner approval is needed before changing to immediate invoicing/pending updates or scheduling downgrades at period end. Cancellation is scheduled at period end and can be reversed before cancellation. The existing default trial is 30 days, configurable by SERVONAS_TRIAL_DAYS, with eligibility checked against subscription history. Keep current policy pending approval. Seven-day grace is already implemented; confirm it commercially. Review Stripe customer email settings and decide whether to send additional Servonas notifications for renewals, failures, cancellation and access changes. No new notification delivery is enabled.

Downgrades preserve data and published websites; new restricted actions remain blocked. Historical timecards remain readable for authorized owners and administrators. Active communications resources require administrator review before Starter downgrade; no number is automatically released. Platform subscriptions remain separate from merchant Connect.

## Migration and recovery

Apply only unapplied migrations, in repository order, after owner approval and a read-only production schema/ledger check. Manually applied migrations can have generated ledger timestamps; compare effective definitions rather than relying on filenames alone.

1. `20261221221314_stripe_payment_integrity.sql` (Phase A)
2. `20261222000000_p0_feature_tier_enforcement.sql` (Phase B)
3. `20261222000100_p0_approved_tier_assignments.sql` (Phase B)
4. `20261222000200_p0_platform_access_management.sql` (Phase C)
5. `20261222000300_p0_subscription_lifecycle.sql` (Phase D)

Confirm prerequisite billing/receipt, entitlement, pricing, owner setup, and platform-admin objects and effective function grants. Phase D replaces functions only, with no table rewrite or new index. Earlier migrations include constraint validation, index creation and Phase C trigger/policy changes across tenant tables; these can wait on or block writes. Measure lock time on a production-sized clone, set a short lock timeout for the operator session and retry in a quiet window. No production duration is guaranteed.

After owner approval, take a recoverable database backup and record current definitions and deployment rollback target. Rehearse the exact unapplied chain. Apply compatible migrations in order, verify grants, RLS, suspension and customer access, then deploy the matching app promptly. Keep billing disabled until provider configuration is approved. Check CSB and other existing workflows and monitor webhook failures and locks. If blocked, stop before the next migration. Roll back the application only after checking compatibility with the applied schema. Do not blindly reverse entitlement changes or replay migrations. Prefer a reviewed forward fix; preserve receipts and replay failed events through the signed reconciliation path. Escalate to the owner before restoring data or changing billing.

## Phase E provider checklist

Matthew must authorize configuration and test-mode transactions separately. Verify the platform Stripe account, not a merchant Connect account. In each environment use its matching STRIPE_SECRET_KEY, STRIPE_SERVONAS_BILLING_ACCOUNT_ID, STRIPE_SERVONAS_BILLING_MODE (test or live), STRIPE_SERVONAS_GROWTH_PRICE_ID, STRIPE_SERVONAS_SCALE_PRICE_ID and STRIPE_SUBSCRIPTION_WEBHOOK_SECRET. Verify existing products and active USD monthly recurring prices of 5000 and 15000 cents; do not create duplicates. Map price IDs to growth/scale in servonas_subscription_plan_prices in the corresponding environment. Check account and mode, and keep test and live secrets separate. Set SERVONAS_SUBSCRIPTION_BILLING_ENABLED only after approval and verification; preserve trial policy. Enable the billing portal and review its cancellation and plan-change configuration.

Configure a platform webhook endpoint at /api/stripe/subscription-webhook with its endpoint signing secret. Review checkout session completion/async events, subscription created/updated/deleted and invoice paid/payment_failed against the route's supported events. Verify raw signed delivery, duplicate delivery, failure retries, lease recovery and fresh-state reconciliation. In test mode exercise successful Growth/Scale payments, failed card, abandoned checkout, upgrade, downgrade, cancellation/reversal, failed renewal and recovery. Verify web/mobile refresh, no unauthorized access, and separate merchant Connect. Do not use live cards or change customer terms. Record results before enabling live billing.
