# Coordinated financial integrity engineering report

**Decision — production NO-GO.** Local integration is incomplete. No release, PR publication, financial transaction, customer communication or production action was authorized or performed. No Jira is ready for closure.

## Inventory and integration

| Workstream | Preserved source | Local disposition |
|---|---|---|
| #127 P0 | `codex/jira127-phase2-authorization` at `c07d324fc802a1fa986577c1160b7b370509e87b` | Clean source preserved; integrated locally |
| #136 P1 | `local/main` at `133f65a68aaa5d45cc776c5be1df99e81df9f63b`; historical confirmation branch `28126279bd3ebca6eb4b11ae9326f9dfd5c901cc`; reauthorization branch `8c05f399522af633422d43125ea72d98a7f6bfba` | Integrated deployed-equivalent main functionality and added local candidate changes |
| #183 P0 | `codex/jira183-phase2-reconciliation` at `4aa80815791dc05430708ae10b123de87711faae` | Source and untracked preflight report preserved; integrated its candidate commits |

Integration branch `codex/financial-integrity-coordinated` in `/private/tmp/servonas-financial-coordinated`. The reviewed code checkpoint is `0dfccbc1ff96029bff441c7551be8fe6dadbceb1`; subsequent local commits record this report and the synthetic Booking #182 fixture. The original workspace and both source clones remain untouched. The refreshed remote main is `734efcfab595de223d03bd0fbc236117121e5846`. Its two additional #38 delivery-pricing commits were reviewed and incorporated locally, then its ancestry was integrated to keep the PR comparison clean. GitHub metadata showed PR #1246 remains draft and #1238 remains draft; main contains the equivalent reauthorization change. PRs #1236, #1240 and #1241 are merged. Confirm current remote state before any future publication.

The integration uses the #127 lineage, its #38 change and the #183 candidate commits. Remote #127 branches `codex/jira127-financial-remediation` at `a5b10d4ee8ee2fb58c8c381ac6dec9e7bfff9bd8` and `codex/jira127-production-acceptance-remediation` at `79ed43b904477142a5b3ff57a7db0d8e5ef12f2c` are older divergent candidates. They were inspected and retained remotely. The requested #127 branch exists locally and was absent from the remote branch list. Shared exports were reconciled. Existing #136 editor, tax removal and authorization code were preserved. No historical branch was blindly merged. Changes to candidate migrations are limited to unreleased local candidates. No integration push or PR creation occurred. The local integration includes a reviewed merge of current main for ancestry only. The initial integration scope was 214 files, +9,003 / −382. See the current scope below.

## Implementation and open work

### #127

Live identity and membership checks protect financial grants and cash/check collection. The collection RPC uses the shared booking lock, checks the canonical projection and a single reconciled outstanding invoice, rejects competing operations and mismatched idempotency keys, and records attribution, method and time. A private transaction context permits only linked derived writes during validated collection. Operational presentation and redaction remain in place. Local Phase 2 and 3 acceptance remains separate from production acceptance.

Remaining work includes independent security review of effective grants, direct API and RPC permissions, full PostgREST checks for the coordinated candidate, concurrent cash/card acceptance on the final schema and physical device validation. Historical unapplied paid holds remain read-only. Their classifier is retained. Any reconciliation requires separate owner approval and an auditable, individually reviewed plan.

### #136

Existing editor and amendment contracts remain intact. Authorized web and native views show authorization history. The authorization event uses the existing push queue and a generic in-app notification, with deduplication and recipient checks. A draft-only reminder configuration and durable queue support explicitly selected rules, with suppression on revocation, booking changes and disabled drafts. No schedule is approved or activated. A delivery worker, fresh consent and secure-link rechecks, and business notification after rental completion remain to be integrated before activation.

Smart Upsell source contains a customer-facing entry point with legacy execution disabled. Its actual production configuration was not inspected. The existing legacy paid-hold path cannot safely commit revision-bound changes. A replacement contract must bind the server-priced offer and inventory, tax, customer acceptance, checkout claim, paid evidence and atomic commit to the current booking revision. Resolve duplicate webhooks and payment received before commit without automatic refunds or unsafe retries.

Financial address changes still require a revision-bound #39/#136 contract. Bind verified address, fee, tax, invoice and fulfillment changes to a reviewed quote. Recheck locks and current revision, record approval, invalidate obsolete authorization and require renewed consent before collection. The existing unlinked, financially unchanged operational path remains available. Linked or financially changed addresses continue to require review.

The original 34 scenarios and new requirements remain in [the #136 tracker](jira136-acceptance.md). Fully paid amendments, issued invoices, refunds, advanced repricing, native edits, powered equipment, custody, pricing transparency and updated confirmation acceptance remain open. Do not treat the existing restricted editor as complete coverage.

### #183

The existing failure classifier, verified evidence, quarantine, recovery, notification deduplication and dashboard are integrated. The booking/job projection rejects missing totals, paid amounts and balances. Outstanding authorization remains distinct from failed payment. Existing sandbox evidence is retained without new provider calls. Local tests use synthetic recipients and stub providers.

Remaining gates include production-equivalent trigger and grant review, physical device receipt and navigation, full CI disposition and independent acceptance. Formal acceptance remains 0/30. Historical Job #139 and Job #150 were not changed.

## Shared architecture

| Area | Contract and ownership |
|---|---|
| Authorization | #127 live tenant membership and active identity; explicit manager grant; separate administration; independently enabled assigned collection |
| Financial lock | #39 `lock_booking_financial_operations` serializes booking claims and mutations; #136 revision evidence and #183 checkout claims must share it |
| Reconciliation | Canonical payments, booking and invoice balances, tax, refunds and job projections remain distinct; missing evidence requires review |
| Lifecycle | Requested authorization, authorized consent, scheduling, processing, failure and paid balance are separate facts. A requested authorization is never a payment failure |
| Notifications | Existing booking push queue and #183 incident delivery infrastructure retain separate event identities. Provider uncertainty requires review. SMS requires current consent |
| Shared objects | `bookings`, `invoices`, `payments`, `payment_attempts`, `booking_payment_authorizations`, `booking_amendment_*`, checkout claims, `booking_confirmation_events`, `business_notifications` and workforce facts |

The [migration inventory](migration-sequence.md) gives exact ordering and the historical version mapping. The prior #136 migration mapping is evidence from an earlier catalog review. No production history was changed.

## Validation and limitations

* The focused #127/#136/#183 TypeScript test selection passed 98/98 after updating the HTTP fixture for the approved employee presentation and authorization response. The added synthetic Booking #182 fixture verifies $100.18 total, the preserved $20.85 deposit and $79.33 outstanding authorization using stubbed tax inputs. This count includes a nested HTTP subtest and differs from the original full regression count.
* Disposable #127 authorization, collection, revocation and lock tests passed on the final scoped collection context. The full-schema fixture also passed actual booking, invoice, payment attribution and workforce metric writes.
* #183 PostgreSQL recovery, replay, checkout and webhook concurrency tests passed. The notification suite passed with stubbed push and SMS providers.
* Full native PostgreSQL 17 migration rehearsal normalized 557 migration entries and applied 553 migration files and exercised #136 tax, replacement, authorization, reminder and concurrency paths. Supabase facilities are local stubs. See the final handoff for the additional collection fixture disposition.
* TypeScript produced 34 diagnostic lines on both the integrated candidate and the detached pre-change integration baseline, byte-for-byte identical. Missing local `sharp`, `@electric-sql/pglite` and `esbuild` dependencies account for most diagnostics. This is zero new diagnostics, with typecheck still failing.
* The full CI suite, actual provider delivery and physical devices were not rerun. The cached-container PostgREST attempt stalled in the local database readiness check and was stopped. Its uniquely named resources were confirmed removed. Previous #127 PostgREST and #183 sandbox results remain prior evidence only. Historical full-suite failures cannot be waived without current comparison. A further 7 delivery-rule tests passed after incorporating current main.

## Release and rollback

Proposed PR strategy requires Matthew's approval. Keep draft #1246 unchanged. Prepare a #127 authorization PR, a narrow #136 financial-contract prerequisite PR and #183 recovery PR against current main, with a separate #136 presentation follow-up. Do not publish or merge. Review the combined diff for shared migrations and code before splitting. The earliest safe P0 option requires the shared #136 revision, lock and authorization invalidation contracts plus verified effective permissions, migration order and rollback. Those prerequisites remain open, so the option is not ready.

For a coordinated release, first verify catalog equivalence and migration history, rehearse the exact sequence, deploy compatible backend contracts before clients, then separately authorize notification activation. Roll back application entry points and disable new processing if needed. Preserve immutable ledger, consent and audit records. Use reviewed forward fixes for database changes and already committed financial events. No automatic financial reversal is permitted.

## Matthew manual acceptance

1. Verify manager grant and revocation in an existing session, workspace switching and inactive employee denial.
2. Verify assigned cash/check partial and full collection, duplicate attempts, balance display and attribution using approved synthetic environments.
3. Review #136 quote, taxes, discounts, package quantities and customer authorization history. Confirm outstanding requests never imply failure or collection.
4. Review revised pricing for the synthetic Booking #182 case and the preserved deposit. Do not change the historical booking.
5. Review #183 synthetic Job #139 recovery, current balance and resolved alerts. Verify no unauthorized messages or retries.
6. Approve any exact reminder schedule, delivery policy, PR strategy and release separately. No defaults are approved here.

## Muse independent QA

1. Independently review tenant isolation, revoked identities, field redaction, bearer links, notification recipients and direct RPC grants.
2. Verify concurrent amendment, card and offline collection, stale revisions, revoked authorizations, refunds and uncertain outcomes against ledger evidence.
3. Verify migration definitions, RLS, triggers, replay and rollback on a sanitized production-representative schema after authorization.
4. Verify web and physical iOS/Android behavior, notification privacy and approved consent handling. Actual delivery requires separate authorization.
5. Record independent production acceptance for each Jira after a separately approved release. Preserve #183's 0/30 until formal review.

## Owner decisions and closure

Matthew must approve the exact reminder schedule, any new delivery-blocking policy, historical reconciliation, PR publication and release. No additional paid infrastructure or native builds are proposed. #127 remains open pending independent security and production acceptance. #136 remains open for the implementation and acceptance gates above. #183 remains open for CI disposition, release verification and Muse acceptance. Production remains NO-GO.

## Continued local validation and implementation

The candidate remains on `codex/financial-integrity-coordinated`. This section supersedes the earlier PostgREST disposition and the earlier reminder worker status. The original full migration rehearsal remains evidence for the preceding candidate only. No migrations were executed in this continuation.

Current combined scope against verified main is 234 files, +9,813 / −402, including this report, tests and documentation.

### Changes

* #127 now handles the stored generated job total correctly in BEFORE triggers. The collection-only exception permits the reconciled job payment status and timestamp within the validated transaction. A full check settlement exposed the issue through PostgREST.
* #183 checkout claims verify current ledger evidence and linked invoice consistency under the booking lock. Missing or conflicting amounts, stale revisions and competing operations fail closed.
* #136 exposes reconciled accepted line pricing where complete evidence exists, consolidated physical quantities and committed change history on Manage Booking. The owner can save a reminder draft without enabling delivery. The unregistered reminder worker rechecks approved settings, current authorization and reconciled balance, uses the existing secure link and delivery infrastructure, and retains uncertain outcomes for review. The after-rental event creates a deduplicated internal notice. No scheduler, approval or delivery activation was added.
* Address previews now use the read-only delivery quote and allow linked bookings to review a quote. Linked and financially changed saves remain blocked until an atomic amendment contract exists.

### Validation

* PostgreSQL 17.12 and PostgREST 16.8 ran on loopback using synthetic data in copies of the previous disposable rehearsal. The official PostgREST binary checksum matched the release asset digest. The local API passed cross-tenant reads, direct financial field denial, manager grant and same-token revocation, collection permission revocation, partial cash, duplicate and overcollection rejection, and final check settlement. Read-only checks confirmed employee attribution, timestamp, invoice, booking and job reconciliation.
* A rollback-only full-schema recovery fixture passed revised balances, stale revisions, inconsistent ledger and invoice evidence, and claim replay. The two revised candidate function definitions were compiled in disposable test copies. No migration files were executed in this continuation.
* Consolidated targeted TypeScript tests passed 123/123. This includes synthetic reminder suppression, duplicate claims, uncertainty and disabled behavior. No provider delivery was performed.
* TypeScript still reports the same 34 diagnostic lines as the previous candidate. The typecheck exits unsuccessfully because of the existing missing local dependencies and diagnostics.
* Five focused CI files produced 10/16 passing on both this candidate and an archive of verified/main at `734efcfab595de223d03bd0fbc236117121e5846`. The six matching failures concern checkout presentation, the booking gate, manage links, payment policy and two Smart Upsell assertions. The Smart Upsell deposit-basis mismatch remains a material policy/contract check. No full CI or physical-device acceptance was run.
* Existing full-schema rehearsal evidence covers the preceding candidate. Rehearse the final candidate and effective notification RLS before release. No production access, provider calls, migration execution, publication or deployment occurred.

### Remaining work and release decision

#127 has local permission and collection evidence, including live PostgREST checks. Independent security and physical acceptance remain open. #136 still needs atomic revision-bound Smart Upsell, financial address and replacement contracts, including customer acceptance, provider payment evidence, inventory locking, authorization invalidation and replay handling. The current deployed contracts do not safely cover these cases. Fully paid and issued-invoice amendments, refunds, advanced repricing, custody, native editing and optional updated confirmations remain open. The reminder worker has no activation path and requires separate owner approval of any schedule and delivery testing.

#183 recovery checks pass on the synthetic amended balance. CI disposition, production-equivalent migration review, physical delivery/navigation and independent acceptance remain open. Formal acceptance stays 0/30. The #136 original 34 scenarios remain in its tracker.

Production remains NO-GO. A narrow P0 release requires the shared #136 financial contracts, final migration and concurrency rehearsal, and independent security review. Recommend ordered PRs for shared financial safeguards, #127 and #183, followed by noncritical #136 presentation. Preserve draft #1246. PR publication, historical reconciliation, reminder activation and release require separate authorization. No ticket is closed.

The current authorization permits local testing and implementation, with migration execution prohibited. New database contracts for the remaining #136 mutations need a separately authorized local migration revision and rehearsal before they can be safely enabled. Historical paid holds remain read-only.
