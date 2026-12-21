# Jira #173 Phase 5G

## Scope and baseline

The original Phase 5E commit `f9fbdd56de1caa4efddafb9bac217a5b6a7ecabc` remains an ancestor. Current remote main was `47278e205737f1846c5128b4d61807961eb6c9d1` at preflight. Its intervening changes were applied locally, with the repository Vercel configuration reconciled separately. No merge or push was performed. The original worktree remains untouched.

The migration replaces only `rental_return_context` and `record_rental_return` with their existing signatures and grants. Active pickup assignees can use the canonical custody functions for the matching tenant, job and booking. The legacy parent-assignment fallback remains available when no operation assignments exist for the job. When operation assignments exist, the pickup assignment is required. Office access remains as before. Employee resolution also accepts the active assigned technician profile when the direct employee user link is absent, provided it does not conflict. The existing receipt, fingerprint, locking, exception-resolution and completion checks remain in place.

Mobile adds an operation-scoped list and detail path for assigned operations without a parent assignment. Existing operation transition and checklist endpoints now authorize the specific operation before privileged reads or writes. Existing canonical transition and return functions remain the mutation paths. No parent assignment is created. The existing job-detail route remains available for legacy job assignments.

## Authorization matrix

| Actor | Before | After |
| --- | --- | --- |
| Active pickup-only assignee | Mobile parent gate and custody RPC denied | Assigned pickup, verification and return only |
| Active delivery-only assignee | Mobile parent gate denied without parent | Assigned delivery only; pickup denied |
| Distinct delivery/pickup staff | Parent gate could block either | Each operates only their own operation |
| Both operations assigned | Parent gate could block | Both explicitly assigned operations |
| Legacy parent assignee | Existing job access | Existing job access; custody fallback only without operation assignments |
| Owner/admin/manager | Existing office permissions | Existing office permissions; financial visibility unchanged |
| Revoked, inactive, unassigned or other tenant | Denied | Denied |

## Validation

PostgreSQL 17.12 ran the actual canonical authorization predicates, manifest, workflow guard, transition and return functions against a minimal local fixture. Tests include independent and dual assignments, membership revocation, inactive staff, cross-tenant denial, legacy fallback, missing/damaged reports, physical-return and sequencing guards, concurrent return and completion replays, request reuse denial, and rollback. The fixture substitutes identity and supporting tables and does not reproduce the entire production schema or all triggers. On this host, a temporary process-local interposition shim was needed for PostgreSQL shared memory/semaphores because system IPC was exhausted. The server and SQL engine were native PostgreSQL. The checked-in script also runs on ordinary PostgreSQL 17 installations without the shim.

Focused application regression tests passed 72/72 (69 regression tests and 3 new authorization-gate tests). Root and mobile TypeScript passed. Focused ESLint passed on 10 changed application files. Build 11 local iOS fingerprint exactly matches the runtime returned by read-only production EAS channel inspection. See `eas-evidence.json`. No native build or update was created.

## Production preflight

The prior Phase 5F read-only audit found five open delivery and five open pickup assignments for Copper State Bounce, with no missing parent assignments, and zero platform-wide mismatches. This is historical evidence and cannot establish current live function definitions or current data. No production SQL was executed during 5G. Before any separately approved migration, run `production-preflight.sql` read-only and compare live definitions and ACLs to the repository baseline. Stop on drift. Review `post-migration-verification.sql` after an approved migration. The verification script checks structure, and authorized test identities are still required for behavior.

## Release and rollback

1. Obtain explicit approval for PR publication, then independently review the migration and current-main changes.
2. Obtain separate production SQL and deployment approval. Capture live function definitions and grants. Review the preflight before applying the exact migration in `supabase/migrations/20261221174826_jira173_operation_scoped_rental_return.sql`.
3. Deploy the backend before the mobile update. Verify existing web/mobile flows and operation-scoped access with authorized test identities. Verify custody and financial restrictions.
4. Publish an OTA only after separate authorization and verify Build 11 receipt on Matthew's iPhone. Keep Phase 4 authenticated role, cross-tenant and functional acceptance open.
5. If needed, restore the prior backend and use `emergency-rollback.sql` to restore the original function definitions and grants. Compare against the captured live definitions before executing. Roll back the mobile update to production group `30218173-0750-48e0-bf82-7cff5a16f6b4`, iOS update `01a29704-bda9-7ee0-96db-42ce59aa1595`, using the approved EAS procedure.

Both Vercel projects, `servonas` and `servonas-phase1-complete`, are linked to the same GitHub repository. Read-only project API inspection confirmed root directory is null for both, so root `vercel.json` applies. It disables Git deployment for `codex/jira173-phase5g-local`. No branch was pushed and actual preview suppression was not exercised. Confirm the branch name and effective settings again before any authorized publication.

## Recommendation

GO for owner review and separately authorized PR publication with the configured branch name. Production release remains NO-GO until live SQL preflight, migration review and authenticated acceptance are separately authorized and completed. No production writes, pushes, PRs, merges, deployments, native builds or OTA updates were performed.
