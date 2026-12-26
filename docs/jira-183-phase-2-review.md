# Jira #183 Phase 2 owner review

Formal acceptance remains 0/30. This candidate is local only. No production
payments, records, notifications, migrations or deployments were touched.

## Baseline and coordination

Base commit 3bf0114e367355abb70de4fabe38418cbc0f1ff1, refreshed from origin/main.
Branch codex/jira183-phase2-reconciliation in /private/tmp/servonas-jira183-phase2.
The original working tree was left untouched.

PR #1238 changes gated reauthorization and collection consent. Its draft remains
open and its reported CI is red. Coordinate its payment claim and authorization
changes before integration. PR #1237 is an open draft for mixed checkout tax
allocation. Its extraction overlaps the already merged #1229 and #1242. Do not
merge both versions. This candidate changes neither pricing nor authorization.

## Findings and changes

The baseline catch in recurringBilling quarantined all thrown errors. A card
decline could leave a pending payment and attempt. The invoice webhook also
acknowledged any duplicate ledger insert, including a previous failed insert
processing attempt. The webhook used event order even after retrieving the
current intent. These defects are confirmed in source. Historical Job #139
causation remains a hypothesis based on Phase 1 evidence.

The new classifier uses a fresh connected-account retrieval and checks business,
payment identity, amount, currency and automatic collection metadata. It records
the original decline before attempting cancellation of the operation-owned
intent. Cancellation never confirms a charge. A failed cancellation or database
write leaves the collection protected. Missing evidence stays unknown. A generic
card_declined does not imply insufficient funds. Authentication and processing
remain protected. A canceled intent without decline evidence is recorded as
canceled without a fabricated decline reason.

The service-only reconciliation transaction locks the booking and operation,
checks identity, preserves evidence, and transitions the payment, attempt and
operation together. No hosted checkout claim is deleted. Existing shared
financial locks and pending-payment checks still apply. The authorized platform
investigation action uses fresh provider evidence and records an actor audit.
The older evidence-only resolution RPC is revoked.

The invoice webhook claims a durable lease. Completed events are deduplicated,
failed events are reclaimable, and a concurrent active claim receives a retryable
response. Current provider state governs out-of-order delivery. Existing payment
ledger reconciliation and receipt deduplication remain in use. Other webhook
workflows retain their existing handling.

## State transitions

| Evidence | Transition | Collection protection |
| --- | --- | --- |
| Succeeded | pending to succeeded | Canonical ledger reconciliation |
| Verified declined, intent still confirmable | stage evidence, cancel owned intent, verify canceled, atomic failed | Release only the obsolete payment blocker |
| Canceled, verified ownership | canceled or failed if staged decline exists | Other claims remain protected |
| Authentication | requires_action | Retain |
| Processing or confirmable without evidence | processing or quarantine | Retain |
| Timeout, missing ID, retrieval/cancel failure | quarantine | Retain |
| Later success | reconcile succeeded once | Never downgrade successful operation |

The additive migration creates a restricted evidence table, service-only RPCs
and webhook lease columns. It changes no historical data. The timestamp is
provider event time when available. Otherwise it stays null and verified_at
records observation time.

## Validation

Run tests/jira183AutomaticPaymentOutcome.test.ts with the repository TypeScript
runner. Seven synthetic behavioral tests cover provider classification,
ownership and amount mismatch, retrieval and cancellation errors, staging,
current-state replay and failure to persist evidence.

Run bash scripts/test-jira183-postgres.sh for the isolated PostgreSQL 16
fixture. It verifies the $185 / $92.50 / $92.50 scenario, retained deposit,
unchanged job and custody, preserved token and tax fixture, failed attempt
history, repeated reconciliation, wrong account rejection, and competing
webhook claims in two sessions. The schema is a minimal synthetic model.
Run bash scripts/test-p0-completion-payment.sh for existing claim, balance,
checkout and concurrent collection coverage.

The targeted existing TypeScript suite passed 43 tests, including source-contract
checks and synthetic tests. The new suite is reported separately. Full-schema
migration replay, live Stripe test-mode behavior, HTTP webhook integration,
browser and native acceptance remain unverified. The workspace dependency
installation lacks several mobile, PGlite and web packages, so full typecheck
cannot establish a clean repository result.

## Acceptance mapping

These are implementation assessments only. No formal acceptance is awarded.

| Criterion | Status | Phase 2 evidence or remaining work |
| --- | --- | --- |
| 1 | Partial | Provider evidence retained, display pending |
| 2 | Partial | Intent and codes retained, event time when available |
| 3 | Partial | Synthetic insufficient funds and cancellation |
| 4 | Partial | Synthetic expired card classification |
| 5 | Partial | Generic decline without invented detail |
| 6 | Partial | Atomic payment, attempt and operation update |
| 7 | Partial | Verified canceled intent only |
| 8 | Partial | Unknown and processing remain protected |
| 9 | Partial | Existing link remains eligible after blockers clear |
| 10 | Partial | Recovery eligibility tested, checkout follow-up |
| 11 | Partial | Existing card entry, consent review pending |
| 12 | Partial | Existing amount claim tests |
| 13 | Partial | Schedule cleanup remains Phase 3 |
| 14 | Partial | Existing checkout claim and webhook concurrency tests |
| 15 | Partial | Existing ledger, tax and job status follow-up |
| 16 | Missing | Phase 4 push |
| 17 | Partial | Existing booking navigation, failure destination pending |
| 18 | Missing | Phase 4 eligible SMS |
| 19 | Partial | Existing strict consent must be reused |
| 20 | Missing | Recovery SMS template and disclosure tests pending |
| 21 | Partial | Existing delivery safeguards, incident identity pending |
| 22 | Missing | #173 failure projection |
| 23 | Missing | #173 resolved alert projection |
| 24 | Partial | Attempt evidence and audit, notification history pending |
| 25 | Partial | Synthetic database scenario, full lifecycle pending |
| 26 | Missing | Job payment status synchronization in Phase 3 |
| 27 | Partial | Web and native paid display validation pending |
| 28 | Partial | Blocker removal tested, UI warnings pending |
| 29 | Partial | Failed history preserved in fixture |
| 30 | Missing | Full recovery and notification acceptance pending |

## Release assessment

GO for owner review of this local candidate. NO-GO for release until full-schema
replay and CI pass, including real database ledger/tax replay and authenticated
webhook integration. Review the existing invoice failure email behavior and
webhook lease expiry under long-running processing.

Phase 3 must address one-time Manage Booking consent for off-session setup and
synchronize persisted job payment status without changing operational state.
Combine the relevant candidates if customer recovery cannot be safely offered
independently. Phase 4 must wait for safe recovery and owner decisions on
incident identity, manager access, SMS defaults, repeat notifications and
dashboard placement. No automatic retry or historical production repair is included.
