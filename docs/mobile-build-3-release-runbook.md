# Mobile Build 3 release runbook

Status: **NO-GO pending completion of V2 transaction coverage and physical-device acceptance.**

## Phase C native database results

On PostgreSQL 16.16, `PATH=/opt/homebrew/opt/postgresql@16/bin:$PATH PRICING_DB_MODE=native bash scripts/test-pricing-migrations.sh` passed against a newly initialized temporary cluster. The harness creates and destroys its own cluster and database; it does not use Supabase, staging, or production.

The run executed real concurrent allowance and platform-fee transactions, verified service-role-only RPC grants, tenant RLS, idempotent receipt claims, fee-reservation release/capture behavior, and tenant migration rollback recovery. During validation, the harness was corrected to derive fee cycle bounds from the tenant billing anchor, its subscription fixture was aligned with the required primary key, and the subscription receipt claim migration now supplies its required processing state.

The independent V2 harness passed 16 assertions with zero failures on native PostgreSQL 16. Run it from the repository root:

```sh
PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH" bash scripts/test-assisted-rental-booking-v2.sh
```

The harness verifies its data directory before applying SQL and uses a private Unix socket. It loads the canonical reservation function from the shared inventory migration, followed by V2 and the forward repair migration. The repair binds rental items to the requested tenant and qualifies the add-on count column that PostgreSQL previously rejected as ambiguous.

The run verified persisted event and pickup times, multi-day duration, quantity and shared-resource conflicts, one committed booking from competing requests, replay and quote fingerprint rejection, booking totals and add-on charges, rollback after add-on rejection, tenant boundaries, and authenticated role denial. Successful transactions executed as `service_role`.

Remaining release gates include the complete dependency chain and current legacy RPC, explicit delivery and pickup window persistence, add-on inventory coordination, allowance coordination with V2, and application-level downstream job creation recovery. The isolated pricing harness result remains separate evidence for the allowance ledger.

## Database sequence

Use a disposable PostgreSQL 16 database first. Apply repository migrations in their ordered filename sequence; the booking-critical dependency chain is `20260911000200_shared_rental_inventory.sql`, `20260921000100_add_rental_items_to_existing_booking.sql`, `20260928000200_rental_date_pricing.sql`, `20260929000100_assisted_multi_item_booking.sql`, `20260929000200_repair_staff_booking_sms_consent.sql`, `20261202000100_assisted_rental_booking_v2.sql`. Apply any chronologically intervening migration that defines referenced tables, columns, or functions.

Before production, execute V2 transactions in the disposable database as `service_role` and verify: timed/multi-day conflicts, add-ons, tenant isolation, idempotency, financial snapshots, rollback, allowance coordination, and a downstream job-creation failure. Then apply the same ordered migration set to staging, verify, and only then apply it to production through the approved Supabase migration process. Never run `20261202000100_assisted_rental_booking_v2.sql` manually against production before the preceding migrations are recorded.

## Backend and mobile sequence

1. Deploy the backend containing the V2 RPC caller and mobile `/api/v1` routes.
2. Confirm `create_assisted_rental_booking_v2` is executable by `service_role` only; `anon` and `authenticated` must be denied.
3. Configure EAS environments with names only: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_BASE_URL`, and (where Expo resolves it) `EXPO_PUBLIC_EAS_PROJECT_ID`. Do not place service-role, Stripe, Twilio, or other private credentials in `EXPO_PUBLIC_*` variables.
4. Keep preview on channel `preview` and environment `preview`; keep production on channel `production` and environment `production`.
5. After approval, create TestFlight Build 3 with `npx eas-cli@latest build --platform ios --profile testflight`; do not publish an OTA update as part of the build.
6. For the production store artifact, use `npx eas-cli@latest build --platform ios --profile production`, then submit only after approval with `npx eas-cli@latest submit --platform ios --profile production`.

## Physical-device checklist

- Sign in/out, expired-session recovery, office/technician role routing, and workspace switching.
- Create rental and service bookings; exercise duplicate customer, add-on, unavailable inventory, quote change/reconfirmation, background/retry, and duplicate-submit paths.
- Verify created job/booking in both mobile dashboard and web dashboard.
- Confirm push registration creates one device intent and does not duplicate notifications.
- Check messages, job status, time clock, timecards, preview versus production channel isolation, and iOS fingerprint compatibility.

## Rollback

Disable the affected backend route or revert the backend deployment first; do not delete bookings or financial snapshots. Stop mobile rollout in App Store Connect / EAS channel policy, retain the previous TestFlight build, and investigate with request IDs and idempotency keys. Database rollback must be a forward repair migration—never destructive reversal of booking records.
