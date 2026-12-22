# Jira #173 · Phase 5.1A

## Candidate and scope

Preserves Phase 5.1 commit `4411b7cef660384a08d1960cd5ef5cf40092dab3` on a separate local branch. GitHub main was `32f7d3ef0f746cb2ad418ae45debbe102d617306` at preflight. No Phase 6 work was modified.

## Findings

The existing job RPC locks the job and the active-primary and active-technician unique indexes prevent duplicate *active* rows. Its implementation nevertheless revokes and reinserts assignment history on each call, accepts no expected version and does not use its request ID to deduplicate parent writes. The web notification service records two stub events after the write without a request key. Retries or simultaneous submissions can therefore duplicate history and notifications, and a later write can overwrite an earlier choice. The mobile client’s precheck and button lock do not prevent a race between clients.

Existing operation RPCs lock operations and check event request IDs. They do not validate payload reuse or compare the expected assignee. The new mobile flow exposed these existing weaknesses to additional concurrent clients. Assigning both operations uses separate transactions, so one can succeed while the other fails.

## Proposed correction

The additive migration creates an RLS-protected request ledger and an authenticated RPC. It checks the actor’s business role and locks the tenant’s job and relevant operations. It compares the expected primary, rejects stale writes and request ID reuse with different payloads, and delegates changes to the existing canonical RPCs. Parent-job notification stubs are inserted in the same transaction as the change and ledger result. Retries of the same request return the saved result. No-op changes produce no notification.

Each operation remains independently committed. A partial result is displayed and the remaining operation can be reviewed and retried. Parent unassignment with helpers, or parent changes with observers, requires web review to avoid discarding other assignments. Existing web RPC signatures remain unchanged.

The guard protects mobile requests. Legacy web writes still use their existing RPC and notification path. Cross-job scheduling conflicts are checked by the existing server policy before the RPC; a simultaneous assignment to different jobs can still race, as in the existing workflow. The migration does not provide global dispatch serialization or change scheduling, payment, inventory or custody.

## Validation

- 53 focused TypeScript regression tests passed.
- Root and mobile TypeScript and focused ESLint passed.
- Native PostgreSQL 17 disposable-cluster tests passed for concurrent identical and conflicting requests, lost-response replay, notification counts, independent operations, partial recovery, reassignment, unassignment, tenant and eligibility denial, preflight and rollback.
- The host exhausted SysV shared memory. Native tests used the local macOS IPC shim. SQL and separate PostgreSQL sessions were real. Standard unshimmed startup failed. The script also supports a normal PostgreSQL installation with `PG_BIN`.
- Production-environment iOS EAS fingerprint matched Build 11 exactly at `4554768ed8197fe4ca26bbd52975a321e85a274d`. No build or update was started.

## Review files

- `assignment-review-board.png` is the high-resolution board.
- `screens/` contains individual browser-rendered previews using illustrative data, not native-device screenshots.
- `preflight.sql`, `verification.sql`, `rollback.sql` are proposed operational scripts. No production SQL was run.
- The migration is `supabase/migrations/20261221235746_jira173_assignment_request_guard.sql`.

## Release recommendation

GO for owner review. NO-GO for production execution until owner approval and a read-only production preflight confirms the expected signatures, columns and permissions. Deploy the migration before the dependent backend, then validate the backend before any OTA. Roll back the dependent backend before disabling the RPC. Rollback retains the request ledger and does not undo assignments.

Physical iPhone acceptance and live role/RLS verification remain open. No pushes, merges, deployments, builds or OTA publications were performed.

## Phase 5.1B direct-RPC review

The original Phase 5.1 implementation is `4411b7cef660384a08d1960cd5ef5cf40092dab3`. The earlier report's `4411b7cef660384a08d1960cd5ef5cf40077d38f` is not present in the local Git object database. The shared prefix is not a valid full SHA. The Phase 5.1A guard commit `9d6aaf617fb9b7e97021c43ee944938c0d65d20f` has the verified implementation as its parent.

The direct mobile RPC now checks current business membership, linked employee activity, business deletion and the job-management entitlement. The canonical web gate uses owner/admin/manager plus the job-management entitlement; no separate manager assignment permission was found in the web action. The RPC also checks configured overlap policy for job and independent operation assignments, including job arrival windows. Off-duty technicians are rejected. A disabled conflict policy remains disabled. Separate jobs can still race concurrently, and legacy RPCs retain their existing behavior.

The earlier production preflight matched the six canonical function bodies, grants, RLS and indexes and found the proposed RPC and ledger absent. A subsequent read-only table-metadata inspection confirmed the new dependency columns and RLS. No production SQL was executed for this review. Live entitlement values and direct RPC behavior were not tested in production. Repeat the supplied preflight before any separately approved migration.

All nine accepted visual states remain unchanged. Standard Linux PostgreSQL CI covers direct calls as well as replay, concurrency, assignment isolation and rollback. The macOS local fallback is not the standard CI evidence.
