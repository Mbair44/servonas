# Jira #183 — local financial recovery candidate

Formal acceptance remains **0/30**. This is an implementation assessment for Matthew.
No production data, payments, notifications, migrations, deployment or remote
branches were changed. No PR was opened.

## Baseline and coordination

The candidate extends local commit `e4cad42d` on
`codex/jira183-phase2-reconciliation`, in
`/private/tmp/servonas-jira183-phase2`. Its discovery base is
`3bf0114e367355abb70de4fabe38418cbc0f1ff1`. The original dirty checkout
was preserved. A detached worktree at `e4cad42d` was used for test comparison.

Read-only PR inspection found #1238 open on
`codex/jira136-payment-reauthorization` and #1237 open on
`codex/jira-173-6d6-finance`. Coordinate the authorization and claim changes
with #1238 and the tax allocation with #1237 before integration. Neither PR
was modified. #117 and #152 own broader collection and completion behavior.
#136 owns changes to the obligation and explicit reauthorization. #173 owns
dashboard work. #184 remains outside this scope.

## Findings and implementation

The Phase 2 source finding remains confirmed. The old automatic collection
catch quarantined definitive declines and the invoice webhook acknowledged
failed duplicate events. Historical Job #139 causation remains a hypothesis.
The actual incident was not accessed or repaired.

* `lib/financial/automaticPaymentOutcome.ts:4` classifies fresh connected-account
  intent evidence. Lines 31–56 verify identity, amount and currency and cancel
  only an operation-owned confirmable intent before release. Missing evidence,
  processing and authentication retain protection.
* `lib/financial/reconcileAutomaticFailure.ts:7` and
  `supabase/migrations/20261226001333_jira183_failure_reconciliation.sql:57`
  retain evidence and reconcile the payment, attempt and operation atomically.
  Cancellation failure or persistence failure leaves the blocker in place.
  Authorized administrator recovery remains exceptional.
* `lib/bookingManage/recoveryBalance.ts:3` reads committed booking totals and
  checks the stored balance. Amendment snapshots are already materialized by
  #136 and must not be added again. Inconsistent rows fail closed.
* `app/api/manage-booking/[token]/pay/route.ts:13` reuses the secure link and
  existing checkout infrastructure. The client sends the displayed revision and
  balance, and the database checks them under the shared lock. The existing
  connected-account customer may supply Stripe-eligible saved cards. One-time
  checkout omits future-use authorization. Deposit authorization remains explicit.
* `lib/bookingManage/scheduledCardConsent.ts:3` and the two
  `setup-intent` routes require existing scheduled authorization, explicit
  replacement consent and an unchanged booking revision. Revision-based #136
  authorizations use their dedicated flow.
* `supabase/migrations/20261226003122_jira183_booking_payment_projection.sql:4`
  derives the job projection only for an unambiguous booking whose net ledger
  agrees with the booking totals. The synchronization trigger updates only job payment status
  and its update timestamp. Existing invoice and tax reconciliation remain
  canonical. The payment aggregate trigger at line 33 now prefers the explicit
  booking ID, supports standalone bookings and rejects ambiguous job-only
  associations. Booking lifecycle status is left unchanged because its triggers
  can touch rental operations. The portal derives Paid from the balance.
  No historical backfill is included.
* The same migration at `claim_jira183_booking_checkout` wraps the existing checkout claim with
  revision and exact-balance checks. The replacement `claim_invoice_webhook_event` extends the existing webhook
  lease identity to customer checkout. The webhook checks account, booking,
  session claim, currency and amount before fulfillment. Successful replay
  remains subject to existing ledger and receipt idempotency.

### State transitions

| Provider evidence | Action | Collection protection |
|---|---|---|
| Succeeded | Post canonical payment once and reconcile aggregates | Existing claim closes after verified fulfillment |
| Verified decline on operation-owned intent | Preserve original evidence, cancel, verify cancellation, reconcile failed records | Release only the obsolete operation blocker |
| Canceled, verified identity | Record cancellation without inventing a decline | Other valid claims remain |
| Authentication / processing | Preserve action or processing state | Retain protection |
| Timeout / missing ID / retrieval or cancellation error | Quarantine for reconciliation | Retain protection |
| Duplicate event / concurrent worker | Return processed or retryable busy | Lease protects processing |
| Customer recovery | Check displayed revision and amount, claim shared lock, open one-time Checkout | Existing active checkout and pending collections block |

## Validation

* Installed dependencies with the existing frozen lockfile and lifecycle scripts
  disabled. Root TypeScript and mobile TypeScript checks passed.
* Local Next production-mode build passed with existing lint and CSS warnings.
* `bash scripts/test-jira183-postgres.sh` passed against disposable PostgreSQL 16.
  It executes the production aggregate and projection functions against a minimal
  synthetic schema, checks the $185 / $92.50 / $92.50 completed booking,
  preserved deposit and failed history, stale revision, cross-tenant rejection,
  duplicate claims, read-only preview, native operational projection and
  competing sessions. Native authorization helpers and tax evidence in this
  fixture are stubs.
* `bash scripts/test-p0-completion-payment.sh` passed existing authorization,
  pending-ledger, stale/zero balance, replay and concurrent claim checks.
* `tests/jira183WebhookHttp.test.ts` passed against a local Next HTTP server,
  real Stripe signature verification and synthetic PostgREST responses. It
  covers invalid signature, missing account, failure/retry and competing
  invoice webhook claims. It does not contact Stripe.
* `tests/browser/jira183Recovery.browser.test.mjs` passed desktop and mobile
  Chrome against a local synthetic PostgREST server. It checks the $92.50 action
  and paid-state warning removal. It does not submit a payment.
* Targeted TypeScript suite passed 35 tests with one skipped. This includes
  behavioral classifier tests and existing source-contract and SQL tests.
  The skipped booking-tax migration test remains unexecuted.
* Initial full suite reported 2,977 passes, 88 failures and 15 skips out of
  3,080. The detached Phase 2 baseline reported 2,966 passes, 98 failures
  and 15 skips out of 3,079. The only newly failing named test was a source
  contract for the replaced balance calculation, since updated to check the
  new claim path. Other failures include unrelated pre-existing source
  contracts and timing-sensitive tests. Full-suite green is unestablished.

### Full migration replay

See the final validation addendum below. The isolated script
`scripts/test-jira183-full-chain.sh` generates a unique Supabase project and
unused ports, normalizes the historical baseline, and uses local reset and
lint only. It never links to production. Startup initially failed because
Docker was absent from the restricted PATH and then because the default
health timeout expired. The retry uses a longer health timeout.

## Acceptance mapping

Each status describes local implementation evidence only. P = Partial,
I = Implemented, M = Missing. All criteria still require owner acceptance.
Paths below refer to the sections above and the following test keys.
A = `tests/jira183AutomaticPaymentOutcome.test.ts`;
D = `tests/fixtures/jira183_projection_behavior.sql`;
H = `tests/jira183WebhookHttp.test.ts`;
B = `tests/browser/jira183Recovery.browser.test.mjs`;
N = `tests/fixtures/jira183_native_behavior.sql`.
T = existing tax SQL tests in `tests/stripeTaxFinalPaymentSql.test.ts`
and `tests/stripeTaxLifecycleSql.test.ts`.

| # | Status | Evidence | Remaining acceptance test or dependency |
|---|---|---|---|
| 1 | P | automaticPaymentOutcome:4, A | Display provider reason to authorized office users |
| 2 | I | reconcileAutomaticFailure:11, Phase 2 evidence migration, A | Verify timestamp against a provider event |
| 3 | I | automaticPaymentOutcome:19, A, D | Owner review of insufficient funds fixture |
| 4 | I | automaticPaymentOutcome:20, A | Provider test-mode expired card |
| 5 | I | automaticPaymentOutcome:17, A | Provider generic decline without inferred reason |
| 6 | I | Phase 2 reconciliation RPC:57, D | Verify all operation paths |
| 7 | I | automaticPaymentOutcome:45, D | Verify canceled intent and no other claim |
| 8 | I | automaticPaymentOutcome:14, A | Timeout and authentication provider test |
| 9 | P | tokens.ts:12, pay route:14, B | Legacy link through real test-mode checkout |
| 10 | P | pay route:20, D, B | Complete declined-to-paid provider lifecycle |
| 11 | P | pay route:51, B | New and redisplay-eligible saved cards |
| 12 | I | recoveryBalance:3, checkout claim:53, D | Stale page and amendment race |
| 13 | I | Manage Booking page:55, B | Scheduled authorization expiry browser case |
| 14 | P | checkout claim:53, D, P0 tests | Staff and scheduled collection races across real RPCs |
| 15 | P | projection migration:4, existing invoice RPC, T | Full invoice, tax and ledger lifecycle together |
| 16 | M | Excluded | Phase 5 authorized admin push |
| 17 | M | Excluded | Phase 5 authorized deep link |
| 18 | M | Excluded | Phase 5 eligible SMS dispatch |
| 19 | M | Excluded | Phase 5 consent and opt-out tests |
| 20 | M | Excluded | Phase 5 SMS content test |
| 21 | P | webhook lease:104, H | Phase 5 push and SMS durable deduplication |
| 22 | M | Excluded | Phase 5 authorized financial dashboard |
| 23 | M | Excluded | Phase 5 active alert resolution |
| 24 | P | Phase 2 evidence table, payment history | Phase 5 notification timeline |
| 25 | P | D, H, B | One integrated provider-fixture lifecycle |
| 26 | I | projection migration:31, D | Invoice and no-invoice production-like fixtures |
| 27 | P | B, N, jobs/[jobId]/page.tsx:121 | Native device and role acceptance |
| 28 | P | Manage Booking page:55, B, N | Dashboard and warning projections after replay |
| 29 | I | Phase 2 failure evidence, projection migration:19, D | Verify historical failures excluded across dashboards |
| 30 | P | D, H, B | Integrated lifecycle without manual intervention or duplicate effects |

## Release and migration proposal

Apply the existing Phase 2 reconciliation migration first, then
`20261226003122_jira183_booking_payment_projection.sql`. Deploy the matching
server and web code only after the migration is separately authorized.
No historical data is rewritten by these migrations. Coordinate #1238 and
#1237 first. The safer boundary is the combined Phase 2–4 candidate because
releasing lock recovery alone leaves customer authorization and job projection
risks. Keep automatic notifications disabled.

The read-only preview is `docs/jira183/job-payment-status-preview.sql`. It
requires a tenant UUID and runs in a read-only transaction. It shows proposed
and current status plus financial evidence, with ambiguous rows marked for
review. Any repair requires separate authorization and an idempotent,
tenant-scoped transaction that changes only job payment projection. No
production preview or repair was executed.

## Risks and decisions

The projection intentionally skips ambiguous job associations, inconsistent
ledgers and void jobs. Existing invoices and tax recognition rely on their
current RPCs and triggers. A verified successful external payment can still
require reconciliation after a downstream outage. Existing receipt delivery
idempotency and tax tests were exercised separately, with no real delivery.
The full synthetic lifecycle is split across database, HTTP and browser tests.
Real Stripe test-mode checkout, complete integrated tax/receipt replay and
native device acceptance remain release gates. Other legacy checkout workflows
retain their existing webhook handling.

Matthew should review the combined release boundary, #1238 consent overlap,
the historical preview criteria and whether to authorize a separate repair
later. Manager eligibility, incident identity, repeat notifications, SMS
defaults, reminders, retries and dashboard placement remain undecided.

**NO-GO for production release.** GO for owner review of the local candidate.
Resolve the lint connection and integrated financial acceptance gates before release.
No push, PR, merge, deployment, production migration or production repair
has been authorized or performed.

## Final validation addendum

A fresh disposable Supabase database applied all 554 normalized migrations,
including the exact final candidate migration. Its subsequent lint connection
timed out. An earlier rehearsal completed a full reset and lint before the
last SQL guard and canonical synchronization changes. The local CLI required
Docker on PATH and a longer startup health timeout. The script asserts the
number of applied migrations and optionally repeats the reset with
`JIRA183_REPLAY_RESET=true`.

Final local Next build and TypeScript checks passed. The final full suite
reported 2,980 passes, 87 failures and 15 skips out of 3,082. All failing
test names were present in the detached Phase 2 baseline comparison, which
had 98 failures. The full suite remains red. Some baseline failures are
timing-sensitive and the counts differ between runs.

The final PostgreSQL fixture additionally checks standalone booking settlement,
quarantine rejection inside the claim transaction, idempotent claims and a
competing amendment. It executes the real canonical payment RPC twice and
asserts one payment row. The final browser check passed after the lifecycle
safety adjustment. These tests use synthetic data. No actual Stripe checkout,
native API session, or end-to-end tax and receipt delivery was executed.

### Changed files

* `app/api/manage-booking/[token]/pay/route.ts`
* `app/api/manage-booking/[token]/setup-intent/confirm/route.ts`
* `app/api/manage-booking/[token]/setup-intent/route.ts`
* `app/api/stripe/webhook/route.ts`
* `app/manage-booking/[token]/page.tsx`
* `components/ManageBookingCardUpdate.tsx`
* `components/ManageBookingPayNow.tsx`
* `docs/jira183/job-payment-status-preview.sql`
* `docs/jira183/phase-2-4-owner-review.md`
* `lib/bookingManage/paymentSafety.ts`
* `lib/bookingManage/recoveryBalance.ts`
* `lib/bookingManage/scheduledCardConsent.ts`
* `scripts/test-jira183-full-chain.sh`
* `scripts/test-jira183-postgres.sh`
* `supabase/migrations/20261226003122_jira183_booking_payment_projection.sql`
* `tests/browser/jira183Recovery.browser.test.mjs`
* `tests/effectivePaymentCollection.test.ts`
* `tests/fixtures/jira183_native_behavior.sql`
* `tests/fixtures/jira183_projection_behavior.sql`
* `tests/fixtures/jira183_projection_schema.sql`
* `tests/jira183RecoveryBalance.test.ts`
* `tests/jira183WebhookHttp.test.ts`


## Subsequent validation and owner review

The current [30-point acceptance tracker](acceptance-tracker.md) records the
latest evidence and remaining gates. Formal acceptance remains 0/30.
The earlier validation notes describe the candidate at that point in time.
The user has since authorized local work, GitHub pushes and PR creation for
this ticket. Production changes and merging remain subject to separate approval.
