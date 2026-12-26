# Jira #183 acceptance tracker

Formal acceptance remains **0/30** pending Matthew Bair's review. Statuses
describe local implementation and evidence. They do not confer production
acceptance. The financial foundation starts at `88cb8684`.

| # | Criterion | Local status | Evidence and remaining gate |
|---|---|---|---|
| 1 | Display specific decline reason | Implemented | Web and native failure views use provider codes; `jira183FailureDelivery.test.ts`. |
| 2 | Persist intent, error and timestamp | Implemented | Phase 2 evidence migration and reconciliation; unavailable provider timestamps remain null. |
| 3 | Insufficient funds | Implemented | Stripe test-mode hosted lifecycle and PostgreSQL fixture. |
| 4 | Expired card | Implemented | Stripe test-mode classification and classifier tests. |
| 5 | Other definitive failures | Implemented | Classifier tests preserve generic declines without inventing a reason. |
| 6 | Reconcile payment, attempt and operation | Implemented | Phase 2 reconciliation and disposable PostgreSQL tests. |
| 7 | Release safe locks | Implemented | Verified connected-account intent retirement and claim tests. |
| 8 | Preserve uncertain locks | Implemented | Timeout, processing and authentication regression tests. |
| 9 | Original links recover completed balances | Implemented | Hosted sandbox lifecycle and booking browser fixture. |
| 10 | Pay after decline | Implemented | Hosted sandbox payment and signed local webhook replay. |
| 11 | Different payment method | Implemented | Hosted test card recovery. Saved-method provider acceptance remains separate. |
| 12 | Collect current balance | Implemented | PostgreSQL stale amount and amendment races. |
| 13 | Clear obsolete scheduled messaging | Implemented | Booking recovery browser and balance tests. |
| 14 | Prevent concurrent collection | Implemented | PostgreSQL shared claim and webhook race tests. |
| 15 | Synchronize financial records | Implemented | Canonical payment, invoice, job projection and tax replay fixtures. |
| 16 | Immediate authorized admin push | Implemented | Transactional incident, Expo sender and request fast path; stubbed provider and role checks. Real device gate remains. |
| 17 | Deep link to affected booking | Implemented | Validated booking target parser and existing native navigation. Device cold-start gate remains. |
| 18 | Eligible automatic recovery SMS | Implemented | Existing Twilio adapter, durable worker and secure additional Manage Booking link. Stubbed delivery only. |
| 19 | Consent and opt-out | Implemented | Marketing evidence resolver tests and integrated worker suppression fixture. |
| 20 | No sensitive decline details in SMS | Implemented | Exact recovery template test excludes provider details. |
| 21 | Deduplicate push and SMS | Implemented | Unique incident/installation and incident/SMS indexes, concurrent claim and worker replay tests. |
| 22 | Authorized failure dashboard | Implemented | Web view and native API/screen, tenant and role tests. |
| 23 | Resolve active alerts | Implemented | Canonical payment replay resolves incidents in PostgreSQL. |
| 24 | Preserve timeline | Implemented | Incident, delivery outcomes and resolution timestamps in web history. Provider delivery receipts remain a separate verification gate. |
| 25 | Original regression safeguards | Partial | Synthetic Job 139 and sandbox hosted lifecycle pass. Network code 51 is synthetic when not returned by Stripe. |
| 26 | Sync job payment status | Implemented | Canonical projection and payment replay tests. |
| 27 | Paid on web and native | Partial | Browser, native HTTP and TypeScript pass. Native device acceptance remains. |
| 28 | Clear outstanding warnings | Implemented | Paid projection and active incident resolution tests. |
| 29 | Preserve historical failures | Implemented | Failed attempts retained, excluded from collected ledger and active balances. |
| 30 | Entire lifecycle without duplicates | Partial | Stripe sandbox financial lifecycle and integrated stubbed notification worker pass separately. Real device delivery and production acceptance remain. |

## Executed validation

* `bash scripts/test-jira183-notifications-postgres.sh` passed. It uses
  disposable PostgreSQL, the actual reconciliation functions, concurrent
  claims, current-role checks, stubbed push/SMS, canonical payment replay,
  automatic resolution and the read-only historical preview.
* Local authenticated HTTP tests passed for native owner access, manager and
  technician denial, cross-tenant denial and invalid credentials. The
  PostgreSQL RPC also checks current workspace authority.
* Stripe test-mode hosted Checkout and signed local webhook replay passed
  using the approved connected account ending `k1V4SN`. No real customer
  messages were sent. The notification worker used stubbed providers.
* Root and mobile TypeScript checks passed. Full suite recorded 2,991 passed,
  86 failed and 15 skipped. All 86 failing names also appeared in the
  detached baseline. The navigation expectation was corrected and its
  financial visibility test now passes. See [baseline failures](baseline-test-failures.md).
* The prior full migration rehearsal passed 554 migrations. The current
  full-chain rerun could not access the Docker socket. The new migration
  passed the separate PostgreSQL test. See [lint findings](baseline-database-lint.md).

## Release gates

See [owner review](remaining-phases-owner-review.md) and
[native device acceptance](native-device-acceptance.md). No production
migration, deployment, historical repair or real communication is authorized.

## Final pre-release review

See [the final readiness report](final-pre-release-readiness.md) and
[the criterion-by-criterion review](preflight-acceptance.md) for current
validation, unresolved gates and proposed reviewers. Formal acceptance remains
**0/30**.

Focused follow-up evidence is in [release findings](focused-release-findings.md),
[baseline dispositions](focused-baseline-disposition.md),
[30-point matrix](focused-acceptance-matrix.md) and
[device preparation](focused-device-preparation.md).

## Simplified owner review

See [final PR readiness](final-pr-readiness.md), [30-point review](final-acceptance-matrix.md),
[manual acceptance](manual-production-acceptance.md) and
[dependency handoff](dependency-handoff.md). Formal acceptance remains **0/30**.
No new preview infrastructure is proposed.
