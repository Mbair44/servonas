# Mobile Build 3 release runbook

Database migrations and backend deployment: **NO-GO.** The production migration ledger and Build 2 compatibility remain unverified, and V2 add-on stock coordination is unproven.

Public App Store release: **NO-GO.** Backend clearance and physical-device acceptance are both required. Physical-device acceptance is a separate gate from backend deployment.

## Phase C native database results

On PostgreSQL 16.16, `PATH=/opt/homebrew/opt/postgresql@16/bin:$PATH PRICING_DB_MODE=native bash scripts/test-pricing-migrations.sh` passed against a newly initialized temporary cluster. The harness creates and destroys its own cluster and database; it does not use Supabase, staging, or production.

The run executed real concurrent allowance and platform-fee transactions, verified service-role-only RPC grants, tenant RLS, idempotent receipt claims, fee-reservation release/capture behavior, and tenant migration rollback recovery. During validation, the harness was corrected to derive fee cycle bounds from the tenant billing anchor, its subscription fixture was aligned with the required primary key, and the subscription receipt claim migration now supplies its required processing state.

The independent V2 harness passed 27 assertions with zero failures on native PostgreSQL 16. Run it from the repository root:

```sh
PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH" bash scripts/test-assisted-rental-booking-v2.sh
```

The harness verifies its data directory before applying SQL and uses a private Unix socket. It loads the canonical reservation function from the shared inventory migration, followed by V2 and the forward repair migration. The repair binds rental items to the requested tenant and qualifies the add-on count column that PostgreSQL previously rejected as ambiguous.

The run verified persisted event and pickup times, multi-day duration, quantity and shared-resource conflicts, one committed booking from competing requests, replay and quote fingerprint rejection, booking totals and add-on charges, rollback after add-on rejection, tenant boundaries, and authenticated role denial. Successful transactions executed as `service_role`.

The expanded run applies the rental amendment and date-pricing migrations, both legacy assisted RPC definitions, and the real pricing Phase B allowance migration. It verifies the current staff legacy RPC with a positive deposit, delivery and pickup values in the V2 snapshot, add-on per-booking quantity rejection, and a two-session metered V2 race with a consumed winner and released loser. Replaying the winner leaves one consumed allowance. Per-booking limits do not establish shared add-on stock protection.

The focused application run passed 13 tests. The recovery integration test runs the real route with simulated persistence and a failed job link. The retry returns the saved financial total, skips quote revalidation and allowance claims, and calls the job recovery boundary. The database job request-key unique index protects duplicate inserts, but the test simulates that lower-level boundary.

High severity: confirm the production ledger and resolve any pending duplicate migration versions before applying SQL. Repository review found duplicate versions `20261124000100` and `20261124000200`. The local fixture has no production ledger. Prove stock-backed add-on conflicts and Build 2 booking compatibility. The legacy mobile route passes a zero deposit while the current legacy SQL requires a positive one; the positive-deposit staff regression does not clear this compatibility gap. Prove same-key recovery after a released allowance at a full billing cycle.

Public-release gate: complete physical-device acceptance.

## Database sequence

Use a disposable PostgreSQL 16 database first. Apply repository migrations in their ordered filename sequence; the booking-critical dependency chain is `20260911000200_shared_rental_inventory.sql`, `20260921000100_add_rental_items_to_existing_booking.sql`, `20260928000200_rental_date_pricing.sql`, `20260929000100_assisted_multi_item_booking.sql`, `20260929000200_repair_staff_booking_sms_consent.sql`, `20261202000100_assisted_rental_booking_v2.sql`. Apply any chronologically intervening migration that defines referenced tables, columns, or functions.

Before production, execute V2 transactions in the disposable database as `service_role` and verify: timed/multi-day conflicts, add-ons, tenant isolation, idempotency, financial snapshots, rollback, allowance coordination, and a downstream job-creation failure. Then apply the same ordered migration set to staging, verify, and only then apply it to production through the approved Supabase migration process. Never run `20261202000100_assisted_rental_booking_v2.sql` manually against production before the preceding migrations are recorded.

For this release, verify that the current legacy add-on RPC migration `20261106000300` and pricing/allowance migration `20261122000100` are recorded first. After reconciling the pending ledger, the identified mobile-specific order is `20261201000100_mobile_push_delivery_idempotency.sql`, `20261202000100_assisted_rental_booking_v2.sql`, then `20261202000200_assisted_rental_booking_v2_tenant_guard.sql`. V2 and its repair issue the PostgREST reload notification. Verify API discovery and grants before deploying the caller. The two V2 migrations do not modify the legacy RPC, subscription processing, or platform-fee settings. The pricing migration seeds legacy profiles with rollout disabled. These observations do not replace a review of every pending migration against the deployed ledger.

## Backend and mobile sequence

1. Deploy the backend containing the V2 RPC caller and mobile `/api/v1` routes.
2. Confirm `create_assisted_rental_booking_v2` is executable by `service_role` only; `anon` and `authenticated` must be denied.
3. Configure EAS environments with names only: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_BASE_URL`, and (where Expo resolves it) `EXPO_PUBLIC_EAS_PROJECT_ID`. Do not place service-role, Stripe, Twilio, or other private credentials in `EXPO_PUBLIC_*` variables.
4. Keep preview on channel `preview` and environment `preview`; keep production on channel `production` and environment `production`.
5. After approval, create TestFlight Build 3 with `npx eas-cli@latest build --platform ios --profile testflight`; do not publish an OTA update as part of the build.
6. For the production store artifact, use `npx eas-cli@latest build --platform ios --profile production`, then submit only after approval with `npx eas-cli@latest submit --platform ios --profile production`.

Run EAS commands from `apps/mobile` after approval. For each of `preview` and `production`, provision the three required public variables using the approved environment-specific values:

```sh
npx eas-cli@latest env:create --environment "$SERVONAS_EAS_ENV" --name EXPO_PUBLIC_SUPABASE_URL --value "$SERVONAS_PUBLIC_SUPABASE_URL" --visibility plaintext
npx eas-cli@latest env:create --environment "$SERVONAS_EAS_ENV" --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "$SERVONAS_PUBLIC_SUPABASE_ANON_KEY" --visibility plaintext
npx eas-cli@latest env:create --environment "$SERVONAS_EAS_ENV" --name EXPO_PUBLIC_API_BASE_URL --value "$SERVONAS_PUBLIC_API_BASE_URL" --visibility plaintext
npx eas-cli@latest env:list --environment "$SERVONAS_EAS_ENV"
```

If the project ID is supplied through the environment, use the same command with `--name EXPO_PUBLIC_EAS_PROJECT_ID --value "$SERVONAS_PUBLIC_EAS_PROJECT_ID"`. Update existing variables through EAS instead of creating duplicates.

## Physical-device checklist

- Sign in/out, expired-session recovery, office/technician role routing, and workspace switching.
- Create rental and service bookings; exercise duplicate customer, add-on, unavailable inventory, quote change/reconfirmation, background/retry, and duplicate-submit paths.
- Verify created job/booking in both mobile dashboard and web dashboard.
- Confirm push registration creates one device intent and does not duplicate notifications.
- Check messages, job status, time clock, timecards, preview versus production channel isolation, and iOS fingerprint compatibility.

## Rollback

Disable the affected backend route or revert the backend deployment first; do not delete bookings or financial snapshots. Stop mobile rollout in App Store Connect / EAS channel policy, retain the previous TestFlight build, and investigate with request IDs and idempotency keys. Database rollback must be a forward repair migration—never destructive reversal of booking records.
