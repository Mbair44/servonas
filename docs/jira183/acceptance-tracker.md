# Jira #183 acceptance tracker

Formal acceptance remains **0/30**, pending Matthew Bair's review. The statuses
below describe implementation evidence and do not constitute owner acceptance.
The combined financial candidate covers Phases 2–4 and financial safeguards.
Notification and dashboard features remain excluded.

| # | Criterion | Implementation | Evidence and remaining gate |
|---|---|---|---|
| 1 | Display specific Stripe decline reason when available | Partial | Evidence persisted by `reconcileAutomaticFailure`; authorized display still needed. |
| 2 | Persist intent ID, error and failure timestamp | Implemented | Failure reconciliation migration and classifier tests; provider timestamp remains null when unavailable. |
| 3 | Insufficient funds | Implemented | `tests/jira183AutomaticPaymentOutcome.test.ts`, PostgreSQL fixture; real Stripe test-mode insufficient-funds lifecycle passed. |
| 4 | Expired cards | Implemented | Classifier tests; real Stripe test-mode insufficient-funds lifecycle passed. |
| 5 | Other definitive failures | Implemented | Classifier tests cover generic decline without inferring a specific reason. |
| 6 | Reconcile payment, attempt and operation | Implemented | `reconcile_retired_automatic_payment`, `jira183_behavior.sql`; real Stripe test-mode failure and signed local replay passed. |
| 7 | Release locks on authoritative failure | Implemented | Verified intent retirement and transactional reconciliation, PostgreSQL claim tests. |
| 8 | Preserve uncertain locks | Implemented | Classifier and reconciliation tests; no time-based release. |
| 9 | Original links recover completed balances | Partial | Original-link browser fixture and real test-mode hosted Checkout passed against synthetic tenant. |
| 10 | Pay after definitive decline | Partial | Real test-mode hosted payment and signed local replay passed against disposable PostgreSQL. |
| 11 | Different payment method | Partial | Real hosted Checkout with a new test card passed. Saved-method provider eligibility needs additional acceptance. |
| 12 | Collect authoritative balance | Implemented | Revision and amount checks in checkout claim, stale and amendment race tests. |
| 13 | Remove stale scheduled messaging | Implemented | Manage Booking browser fixture and recovery balance tests. |
| 14 | Prevent concurrent collection | Partial | PostgreSQL checkout and amendment races passed. Provider/staff race coverage remains limited to local fixtures. |
| 15 | Synchronize financial records and tax | Partial | Real test-mode hosted payment with invoice and job projection SQL tests passed. Tax replay tested separately with PGlite. |
| 16 | Immediate authorized administrator push | Missing | Excluded from this candidate. |
| 17 | Push deep link | Missing | Excluded from this candidate. |
| 18 | Eligible automatic recovery SMS | Missing | Excluded from this candidate. |
| 19 | Enforce SMS consent and opt-out | Missing | Existing consent policy unchanged; recovery dispatch acceptance remains. |
| 20 | Exclude sensitive details from SMS | Missing | Recovery messaging remains excluded. |
| 21 | Deduplicate push and SMS | Partial | Webhook leases and receipt dedupe tested; push/SMS incident identity remains. |
| 22 | Authorized financial failure dashboard | Missing | Excluded from this candidate. |
| 23 | Clear active failure alerts | Missing | Failure dashboard and alert lifecycle remain. |
| 24 | Preserve failure, notification and recovery timeline | Partial | Failure evidence and receipt records retained; notification timeline remains. |
| 25 | Full original regression with safeguards | Partial | Integrated test-mode hosted recovery passed with synthetic Job #139 data. Network code 51 remains a fixture assertion where not supplied by Stripe. |
| 26 | Synchronize job payment status | Implemented | Projection migration and canonical SQL replay, including standalone booking test. |
| 27 | Paid on web and native | Partial | Web browser and native HTTP projection tests pass with synthetic data; native device gate remains. |
| 28 | Clear outstanding and failure warnings | Partial | Browser paid fixture, native HTTP projection and hosted payment reconciliation passed. |
| 29 | Historical failure remains audit-only | Implemented | PostgreSQL projection excludes failed payments and preserves original deposit. |
| 30 | Entire lifecycle without manual intervention or duplicates | Partial | Hosted test-mode payment and signed local replay passed. Separate receipt/tax tests passed; notification phases remain. |

## Validation evidence

* `bash scripts/test-jira183-postgres.sh` passed on disposable PostgreSQL 16.
  It covers concurrent claims, stale amendment, tenant isolation, canonical
  payment replay and the existing unique receipt index.
* `tests/jira183WebhookHttp.test.ts` passed over local HTTP with actual Stripe
  signature verification and synthetic PostgREST/Auth responses. Native job
  projection, invalid credentials, cross-tenant denial and financial role
  restrictions passed. This does not exercise real Supabase Auth or a device.
* `tests/paymentReceiptEmail.test.ts` passed including concurrent receipt
  claims with a simulated unique index and a stubbed delivery provider.
* `tests/stripeTaxFinalPaymentSql.test.ts` passed using PGlite, including
  replay after a posted tax job. No tax transaction was submitted to Stripe.
* Full disposable Supabase migration replay passed with 554 normalized
  migrations. Candidate PL/pgSQL functions passed `plpgsql_check` through
  the local container socket. This replaces the timed-out host-port lint
  connection. The public-schema scan completed with 658 functions checked,
  26 errors, 40 warnings and zero skipped. These findings are outside the
  candidate-specific gate and include potential static-analysis false positives.
  They require separate triage and were not compared to a baseline.
* Root and mobile TypeScript checks passed. A previous local Next build and
  desktop/mobile browser fixture passed. No EAS or Vercel build was triggered.
* Full suite: 2,984 passed, 87 failed, 15 skipped. Detached Phase 2 baseline:
  2,966 passed, 98 failed, 15 skipped. Compare failing test names as described
  below before release. Counts vary with timing and the suite remains red.
* The approved connected sandbox account ending `k1V4SN` was verified as
  test-mode, distinct from the platform account, and payment-ready. Real
  Stripe test-mode classification covered expired cards, generic declines and
  authentication requirements. The hosted Checkout run exercised a real
  test-mode insufficient-funds decline, automatic reconciliation, a new
  customer test-card payment and locally signed webhook retry and replay
  against disposable PostgreSQL. No production records were used.
* A second replay run verified one-time authorization and the paid projection
  using the existing paid test session and a fresh synthetic fixture. This
  resume path reconstructs prior failure evidence locally. Stripe delivery
  to a publicly reachable webhook endpoint was not tested.
* Invoice reconciliation passed against disposable PostgreSQL. Tax replay
  passed separately with PGlite and receipt claims passed with a stubbed
  delivery provider. No real tax transaction or receipt delivery was initiated.
* Native API projection and authorization passed with local HTTP fixtures.
  Native device acceptance remains outstanding.

## Approved sandbox association

Matthew designated the connected test account ending `k1V4SN` for the
synthetic rental business. The disposable fixture maps it to
`Jira 183 Synthetic Rental` through `business_payment_accounts`. This is a
local test mapping and does not change Stripe account metadata or production
tenant records. See [the sandbox runbook](stripe-sandbox-runbook.md).

## Owner review

Formal acceptance remains **0/30**. The combined financial candidate is ready
for owner review, with production release blocked pending triage of the red
suite and public-schema lint findings, native device acceptance, and the
remaining notification/dashboard phases. No historical repair, deployment,
production migration or real communication is authorized by this tracker.
