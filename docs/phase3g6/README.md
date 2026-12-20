# Phase 3G.6 — Onboarding reminders and self-service support

## Discovery
The existing daily messages cron and Resend integration provide the scheduling and delivery patterns. Repository documentation is primarily internal engineering material; no existing customer help center was found. A small allowlisted help index provides customer-facing guidance and links back to existing workflows. The existing billing catalog and subscription checkout remain authoritative.

## Reminder controls
Reminders are off by default. Verified owners/admins of workspaces created through minimal registration can explicitly enroll their own email and stop reminders. Existing workspaces without a minimal registration record cannot enroll. A signed, expiring unsubscribe link only disables the matching recipient. Resume links require authentication and workspace authorization. No customer record or payment details are included.

The default inactivity thresholds are 24, 72, 168 and 336 hours. The existing daily cron checks eligibility, so delivery may occur up to a day after a threshold. Only selected, incomplete and non-deferred goals are included. Dismissed checklists, revoked membership and disabled preferences suppress delivery. The latest due stage is claimed once per workspace. Ambiguous delivery failures are recorded as uncertain and require manual investigation to avoid duplicate mail.

Enable delivery only after separate authorization by configuring `ONBOARDING_REMINDERS_ENABLED=true`, `ONBOARDING_REMINDER_SIGNING_SECRET` (at least 32 characters), `RESEND_API_KEY`, `EMAIL_FROM` and an HTTPS `NEXT_PUBLIC_SITE_URL`. Existing cron authentication must be configured. Optional `ONBOARDING_REMINDER_HOURS` contains four strictly increasing hour counts separated by commas. Invalid values use defaults. Consent and retention requirements should be reviewed before enabling delivery.

## Billing
Plan comparison uses the entitlement catalog. The booking limit links directly to Growth selection. Existing $0/$50/$150 monthly prices, 3% eligible platform fee and $99 cycle cap remain unchanged. New checkout checks existing platform customer subscription history and removes a repeat trial when history exists. The existing default is 30 days, configurable through `SERVONAS_TRIAL_DAYS`. Existing database trial provisioning allows 1–90 days while the environment helper accepts up to 365 days. Owner confirmation is needed before changing that policy. Cross-customer identity matching and real Stripe acceptance remain Phase 3G.7 work.

## Migration and cost
Apply `20261220140027_phase3g_onboarding_support.sql` after Phase 3G.5 with separate production authorization. It adds preference and delivery tables and restricted functions. No enrollment or backfill occurs. The existing daily cron is reused; no new scheduled job or paid support platform is added. Incremental costs are database queries/storage and email-provider charges for opted-in deliveries. Actual costs depend on volume and provider plan.

## Validation
Focused tests exercise cadence, secure tokens, mocked delivery, deduplication, help routing, subscription history and existing billing logic. An embedded PostgreSQL rehearsal exercises RLS, enrollment, opt-out and claims in a single session. Native concurrency, real authentication, Stripe test mode and actual email delivery remain Phase 3G.7 gates. Screenshots use isolated local fixtures.
