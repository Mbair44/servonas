# Jira 127 Phase 2F local candidate

**P0 · In progress · Phase 3 NO-GO · Production NO-GO**

Matthew Bair owns approval. Muse independent production acceptance remains mandatory before closure.

## Workspace recovery

The clean worktree at `/private/tmp/jira127-phase2-worktree` was on
`codex/jira127-phase2-authorization` at
`06d06ef001ac17b46ea4fbb15519736cf65b4e71`. The separate primary checkout
contained unrelated modifications and was left untouched. No reset or cleanup was performed.
The Phase 2 and 2B reports were read from
`/private/tmp/jira127-phase2c-validation-artifacts/docs/`. The 2C validation,
acceptance tracker and 2E completion reports were read from the recovered worktree.

## Implementation

The local candidate migration rejects direct authenticated booking financial,
consent, rental-window and delivery-address changes, including for owners and
granted managers. Ordinary operational updates remain available. Direct item
changes and writes to amendment evidence and package allocations are restricted.
The trusted #39/#136 procedures retain their existing shared financial lock and
revision checks. Legacy balance rescheduling now uses that lock and rejects
revision-bound #136 consent changes until renewed authorization.

The legacy delivery-address handler and unversioned item staging and Smart
Upsell checkout paths cannot initiate financial changes. Already-applied legacy
webhook duplicates remain idempotent. Unapplied legacy paid holds fail closed
for reconciliation review. Existing #39/#136 proposal, acceptance and commit
paths remain available under their existing feature gates. Payment processing
and automatic billing retain their separate trusted worker contracts.

Manager financial access and employee cash/check collection remain independently
configurable and disabled by default. Refunds, Stripe, subscription and
permission administration remain separate. Zero-dollar bookings retain
“No payment required.”

## Validation

* Disposable PostgreSQL authorization, payment-state and direct-write tests passed.
  Owner, admin and granted-manager direct booking and item changes were denied.
  Operational notes, legacy scheduling where applicable, and permission audit
  serialization passed. Concurrent shared financial lock contention was observed.
* Full native PostgreSQL migration rehearsal passed with local Supabase stubs.
  The existing #136 paid, unpaid, standalone, tax lifecycle, duplicate
  confirmation and concurrent checkout tests passed. The rehearsal includes
  the candidate migration and exercises the preserved-package commit.
* Loopback PostgREST checks passed for tested nonzero fields, nested queries,
  grant/revoke and tenant isolation.
* Expanded focused regression run passed 171 of 173 tests. Both Smart Upsell
  source/calculation failures also occurred on the unchanged baseline. The
  earlier 148/150 result remains historical evidence for its different selection.
* TypeScript produced 35 baseline and 35 candidate diagnostics with zero new
  normalized diagnostics. Existing missing dependencies and type errors remain.
* New synthetic handler tests verified denial of legacy address changes and
  staging, rejection of unapplied legacy holds, and idempotency for applied holds.

## Remaining gates

* Resolve how existing unapplied paid legacy holds are reconciled through a
  revision-bound workflow. The candidate deliberately stops their automatic
  application and disables new legacy Smart Upsell checkout. Verify the inventory
  of affected holds and the customer-facing replacement before release.
* Verify the complete deployed catalog, ownership, grants, policies and schema
  drift using an independently authorized sanitized comparison. Local bootstrap
  approximates Supabase services and cannot establish production parity.
* Provider failure/replay paths, full persisted operational sequences, device
  acceptance and complete authenticated application coverage remain open beyond
  the tested local paths. No real provider calls were made.
* Review existing TypeScript errors and baseline test failures. Obtain Matthew’s
  explicit approval before Phase 3. Muse independent production QA and Matthew’s
  final acceptance are required before ticket closure.

## Scope and decision

The intended PR continues the existing branch against
`3bf0114e367355abb70de4fabe38418cbc0f1ff1`. The candidate includes the prior
authorization, web, mobile, migration and test changes plus this Phase 2F
boundary correction and evidence. No PR was opened or merged. No production
access, production SQL, migrations, deployments, OTA updates, paid builds or
real financial transactions were performed.

**Phase 3 NO-GO. Production NO-GO.** The local results support review of the
candidate. The legacy reconciliation and remaining acceptance gates require
resolution before release.
