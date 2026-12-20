# Phase 3G.7 release preparation

## Ordered pending migrations

| Filename | Git blob SHA |
|---|---|
| `20261220050000_phase3g_minimal_registration.sql` | `6d0d0042fc142b693bf3eb67d0963aedcf691032` |
| `20261220060000_phase3g_personalized_setup.sql` | `bfaa03a6df99a8986aad60786a66323ebdf367ad` |
| `20261220070000_phase3g_intelligent_defaults.sql` | `68d5bf4cd0a769715e3042a717b62fb0092f4757` |
| `20261220080000_phase3g_stripe_connect.sql` | `3a28e866795cddc77d7dc7ea59cab112488e263e` |
| `20261220090000_phase3g_dashboard_readiness.sql` | `0f67b6a39e3eff5a5e428e386b462bf0430d091e` |
| `20261220140027_phase3g_onboarding_support.sql` | `a332fbe35d45e7e6d0c1f9ce4feabde42fafb9ee` |

## Production preflight and ordering

Run `production-preflight.sql` read-only against the confirmed production project. The observed production metadata has the Phase 3F tables and history entries under versions 20261220051440, 20261220051454, 20261220051505 and 20261220051516. The repository's older Phase 3F filenames must not be replayed. The configurable-job-workflow history entry is 20261219230843. The six Phase 3G versions were absent at inspection. Recheck before execution. Compare schema, not just names, and investigate drift before proceeding.

## Authorized future execution only

1. Obtain owner release authorization, verify a restorable backup and rehearse the exact pending SQL against an isolated production-schema copy.
2. Confirm the reviewed SHA, CI, preflight and migration hashes. Keep public renderer, reminders, registration and onboarding gates disabled.
3. Apply only the six pending migrations in the listed dependency order using the approved Supabase migration mechanism. Record any platform-assigned migration versions and reconcile history without replaying historical SQL.
4. Verify RLS, function grants, unchanged legacy sites and accounts, and disabled gates. Deploy the approved application once through the authorized main release. Verify health and existing customer journeys.
5. If necessary disable feature gates and revert to the previous known-good application deployment. Preserve additive tables, audit records and customer data. Assess any partially applied migration individually before retrying.

## Provider acceptance still required

Use an owner-approved isolated Supabase project and test identities with verified email delivery and Google OAuth configured. Test signup, verification, cross-device resume and duplicate prevention. Use a Stripe test-only account and webhook endpoints with test credentials for Connect onboarding, expired links, payments, refunds, fee caps, subscription lifecycle and retries. Confirm account controller fee responsibility and the account's Stripe pricing directly. Use an authorized test inbox and isolated scheduler for real reminder delivery and unsubscribe. Record evidence without secrets.

## Controls

`PHASE3G_MINIMAL_REGISTRATION_ENABLED`, `WEBSITE_VISUAL_PUBLIC_ENABLED`, `ONBOARDING_REMINDERS_ENABLED` and `SERVONAS_SUBSCRIPTION_BILLING_ENABLED` default off. The website renderer also requires the database rollout gate and explicit authorized per-site activation. Secure foundation and minimal registration database controls must be independently enabled after approval. Keep public onboarding paused. Verify signing secrets and provider configuration without exposing values.

Phase 3F controlled live renderer acceptance remains a separate launch gate. No live financial operations or production changes are part of this candidate.
