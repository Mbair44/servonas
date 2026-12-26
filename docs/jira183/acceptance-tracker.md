# Jira #183 acceptance tracker

Formal acceptance remains **0/30**, pending Matthew Bair's review. The statuses
below describe implementation evidence and do not constitute owner acceptance.
The combined financial candidate covers Phases 2–4 and financial safeguards.
Notification and dashboard features remain excluded.

| # | Criterion | Implementation | Evidence and remaining gate |
|---|---|---|---|
| 1 | Display specific Stripe decline reason when available | Partial | Evidence persisted by `reconcileAutomaticFailure`; authorized display still needed. |
| 2 | Persist intent ID, error and failure timestamp | Implemented | Failure reconciliation migration and classifier tests; provider timestamp remains null when unavailable. |
| 3 | Insufficient funds | Implemented | `tests/jira183AutomaticPaymentOutcome.test.ts`, PostgreSQL fixture; real Stripe sandbox gate open. |
| 4 | Expired cards | Implemented | Classifier tests; real Stripe sandbox gate open. |
| 5 | Other definitive failures | Implemented | Classifier tests cover generic decline without inferring a specific reason. |
| 6 | Reconcile payment, attempt and operation | Implemented | `reconcile_retired_automatic_payment`, `jira183_behavior.sql`; provider integration gate open. |
| 7 | Release locks on authoritative failure | Implemented | Verified intent retirement and transactional reconciliation, PostgreSQL claim tests. |
| 8 | Preserve uncertain locks | Implemented | Classifier and reconciliation tests; no time-based release. |
| 9 | Original links recover completed balances | Partial | Manage Booking browser fixture and claim tests; real checkout gate open. |
| 10 | Pay after definitive decline | Partial | Synthetic recovery and canonical SQL replay; real checkout gate open. |
| 11 | Different payment method | Partial | Pay route and browser fixture; real saved-card eligibility and checkout gate open. |
| 12 | Collect authoritative balance | Implemented | Revision and amount checks in checkout claim, stale and amendment race tests. |
| 13 | Remove stale scheduled messaging | Implemented | Manage Booking browser fixture and recovery balance tests. |
| 14 | Prevent concurrent collection | Partial | PostgreSQL checkout and amendment races; full provider/staff race acceptance remains. |
| 15 | Synchronize financial records and tax | Partial | Canonical SQL replay and separate tax SQL tests; integrated provider/invoice lifecycle remains. |
| 16 | Immediate authorized administrator push | Missing | Excluded from this candidate. |
| 17 | Push deep link | Missing | Excluded from this candidate. |
| 18 | Eligible automatic recovery SMS | Missing | Excluded from this candidate. |
| 19 | Enforce SMS consent and opt-out | Missing | Existing consent policy unchanged; recovery dispatch acceptance remains. |
| 20 | Exclude sensitive details from SMS | Missing | Recovery messaging remains excluded. |
| 21 | Deduplicate push and SMS | Partial | Webhook leases and receipt dedupe tested; push/SMS incident identity remains. |
| 22 | Authorized financial failure dashboard | Missing | Excluded from this candidate. |
| 23 | Clear active failure alerts | Missing | Failure dashboard and alert lifecycle remain. |
| 24 | Preserve failure, notification and recovery timeline | Partial | Failure evidence and receipt records retained; notification timeline remains. |
| 25 | Full original regression with safeguards | Partial | PostgreSQL, HTTP and browser fixtures pass separately; real Stripe lifecycle remains. |
| 26 | Synchronize job payment status | Implemented | Projection migration and canonical SQL replay, including standalone booking test. |
| 27 | Paid on web and native | Partial | Web browser and native HTTP projection tests pass with synthetic data; native device gate remains. |
| 28 | Clear outstanding and failure warnings | Partial | Browser paid fixture and native paid projection pass; integrated provider gate remains. |
| 29 | Historical failure remains audit-only | Implemented | PostgreSQL projection excludes failed payments and preserves original deposit. |
| 30 | Entire lifecycle without manual intervention or duplicates | Partial | Separate local SQL, HTTP, receipt and tax replay checks pass; integrated Stripe lifecycle and notification phases remain. |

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
* Full suite: 2,982 passed, 87 failed, 15 skipped. Detached Phase 2 baseline:
  2,966 passed, 98 failed, 15 skipped. All 87 failing candidate test names
  appeared in the baseline run. Counts vary with timing, so the suite remains red.
* `scripts/test-jira183-stripe-test-mode.sh --fixture-only` passed. The
  opt-in provider test requires a dedicated Stripe sandbox secret and connected
  account in `JIRA183_STRIPE_TEST_SECRET_KEY` and
  `JIRA183_STRIPE_TEST_ACCOUNT_ID`. No real Stripe test-mode call was made.
  The harness uses a direct test PaymentIntent for recovery, so hosted Checkout
  browser submission and signed provider webhook delivery remain separate gates.

## Owner review

Do not treat a passing fixture as formal acceptance. Keep production release
blocked until the Stripe sandbox lifecycle, public-schema lint findings, native device
acceptance and remaining notification/dashboard phases are reviewed. No
historical repair, deployment, production migration or real communication is
authorized by this tracker.


## Sandbox provisioning review

Starting candidate `3f52c23e` was clean. Source-to-destination approval was
requested for the specified existing test configuration. Read-only Stripe
requests verified a test-mode balance and identified the configured billing
account as the platform account. It is unsuitable for rental Connect testing.

The sandbox listed three connected accounts. Two had active card payments,
charges and payouts enabled, but neither had rental-purpose evidence or a
business ID in its metadata. Their masked suffixes were `ewO717` and
`k1V4SN`. The third had a business ID but charges, payouts and card payments
were disabled. No account or business ID matched the tracked repository.
Account labels alone did not establish a rental tenant association.

No account was selected, no Jira test credentials were persisted or
provisioned, and no test payment was initiated. The owner must identify an
enabled connected test account and its synthetic rental business mapping before
the provider lifecycle can run. The original provider gate remains open.
Formal acceptance remains **0/30**. No production Stripe access, PR, merge,
deployment or production data modification occurred.
