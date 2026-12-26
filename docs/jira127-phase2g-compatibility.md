# Jira 127 Phase 2G compatibility review

**P0 · In progress · Phase 3 NO-GO · Production NO-GO**

The recovered branch started clean at `33d3dc9ef3c1f97bc6017119560e1de4588d6eaa`.
No production access, SQL, migration execution, deployment, merge, OTA update or
financial transaction occurred. No migration files changed in this phase.

## Smart Upsell

The repository contains a public token offer page, alternative selection,
checkout route, SMS scheduler and admin activation controls. Production
activation is unknown and was not inspected. Phase 2F disables legacy
checkout even when its environment flags are enabled. The offer page can
still display valid offers. Checkout readiness now also includes the revision
policy, so automated SMS and activation stay disabled while checkout is blocked.

The read-only compatibility assessment uses the existing Smart Upsell price
calculation and compares saved price, tax, deposit and remaining balance,
inventory availability and booking revision. It never authorizes checkout.
Synthetic tests cover matching terms, changed tax, stale revisions and
unavailable inventory.

The existing #39/#136 preserved-package commit requires an authorized
owner/admin actor and staff-recorded acceptance. It does not implement the
Smart Upsell per-offer discount, incremental deposit checkout, or atomic
payment reconciliation. The existing legacy hold and item RPCs remain
blocked. Customer-facing checkout compatibility is an **implementation
blocker**. Reuse the shared lock, revision evidence and inventory validation
when an authorized contract extension is available. Do not enable flags or
fabricate staff acceptance to bridge this gap.

## Delivery address

The existing delivery quote resolver supplies verified addresses and delivery
prices. The new review path checks tenant scope, booking status, mixed booking
and invoice state. A reviewed operational change can be saved with a revision
predicate only for a confirmed, unlinked booking with unchanged fee, explicitly
disabled tax and no active payment authorization. Address unit changes require
review because the booking does not retain a separate unit field. No totals,
balances or consent fields are written by this path. Server-derived delivery
metadata is refreshed when a quote exists.

Financial, taxable, linked-job and authorization-sensitive changes require
business review. The #39/#136 commit contracts do not currently commit address
revisions or reprice tax at a new destination. Full financial-address support
and atomic linked job/location synchronization remain **implementation
blockers**. The UI explains the review requirement. The operational path
requires synthetic database integration verification before release.

## Legacy paid hold reconciliation plan

The read-only classifier accepts sanitized evidence and returns a review
category. It has no database or provider mutation capability.

1. Obtain separate owner approval for any historical production inventory or
   provider/ledger investigation. Use separately authorized, sanitized records.
2. Match tenant, booking, legacy hold, provider payment, currency, amount,
   ledger entry and any committed revision. Preserve all original evidence.
3. Verify already-applied revisions for duplicates. Treat missing or
   inconsistent payment evidence as a manual investigation.
4. For a confirmed paid but unapplied hold, recheck booking revision,
   availability, tax, invoice and current consent. Prepare a fresh authorized
   #39/#136 proposal and explicitly account for any existing payment.
5. Obtain owner approval for each reconciliation disposition. Refunds,
   cancellation, application and deletion require separate authorization and
   the established audited workflows. No automatic action is implemented.

Synthetic cases cover stale revisions, missing ledger evidence, mismatched
amount/currency/payment IDs, unconfirmed payments and already-applied holds.
Historical production reconciliation is a separate owner-controlled activity.

## Validation and scope

The expanded focused regression selection passed 175/177 tests after adding
the legacy webhook test. Two unchanged-baseline Smart Upsell failures remain
in the historical deposit calculation and source assertion. Activation and
SMS tests now verify the stricter effective gate. TypeScript has 35 baseline
and 35 candidate diagnostics with zero new normalized diagnostics.

PostgreSQL, PostgREST and full migration rehearsal results from Phase 2F remain
historical evidence. They were not rerun because this phase prohibited
migrations. No database permissions or locking definitions changed.

The intended PR remains against `3bf0114e367355abb70de4fabe38418cbc0f1ff1`.
It includes the prior candidate and this phase's application assessments,
operational address handling, tests and documentation.

## Decision

**Phase 3 NO-GO.** Customer Smart Upsell checkout and financial address
amendments still need executable, authorized revision-bound contracts.
Linked operational address synchronization also remains open. Historical
production reconciliation, exact catalog parity, device acceptance and Muse
independent production acceptance remain separate release requirements.
Matthew must approve Phase 3 explicitly.
