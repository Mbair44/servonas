# Phase 6B.3 coordinated release runbook

**Status: owner approval required. No production operation is authorized.**

## Compatibility and evidence

Read-only production catalog metadata for the single matching Copper State Bounce workspace showed one active registration with an installation ID. Its member is an active employee, owner and eligible technician with 11 active assignment rows. This establishes potential reliance on the legacy technician flow. The registration has no platform, build or OTA version, and does not record use of that flow. It cannot establish which update this device runs.

Read-only EAS production channel metadata showed the latest iOS group `fbcb362e-84e8-41c0-964e-4b08f36a80d9` (Phase 5.1), previous group `48773d01-1cf0-4901-9047-0c1de218f060` (Phase 5), and earlier group `044b007f-7b3d-4c54-8b2a-16878813e035`. All recorded runtime `4554768ed8197fe4ca26bbd52975a321e85a274d`, matching the local Node 24 iOS fingerprint and Build 11 metadata. The Android production update query returned no groups. Seven-day project-wide runtime insights reported 12 unique OTA users and 2 embedded users. These counts cannot be attributed to Copper State Bounce or summed into an installation count.

Existing office clients retain the legacy list RPC signature and general message routes. They require current office membership or canonical ownership. The old technician screen opens the general inbox and history, which will be denied after backend enforcement. Its message action may fail until the device launches the updated OTA. The updated job-only composer checks the current assignment and sends via the canonical service without returning history. Do not grant general access to keep old clients working.

## Migration dependency check

Read-only catalog checks found `mobile_assignment_requests` and `set_mobile_technician_assignment_v1` present. History records `jira173_assignment_request_guard` as version `20261222004042`. The repository filename `20261221235746_jira173_assignment_request_guard.sql` is the same workstream. **Do not run it again.** Compare definitions and migration provenance before proceeding if history differs.

`tenant_sms_send_receipts` and `persist_tenant_sms_history` were absent. No history entry for SMS persistence or messaging access control was found. The existing customer messaging tables, contact channels, legacy list RPC and private bucket were present. The SMS migration's account-pair uniqueness preflight returned no duplicates. Recheck all prerequisites immediately before any approved execution.

Pending, in order

1. `supabase/migrations/20261221220504_sms_persistence_reconciliation.sql`
2. `supabase/migrations/20261221235928_jira173_customer_messaging_access_control.sql`

The first migration introduces the receipt ledger and atomic history persistence. The second enforces office-only access. Do not run a blanket migration push. If either migration has already been applied under another version, stop and compare definitions and history. Do not repair history speculatively.

## Ordered execution after separate approvals

1. Obtain explicit approvals for maintenance, SQL, merge, backend deployment and iOS OTA. Confirm the P0 reviewer and the exact approved PR head and main SHA. Recheck both Vercel projects and active workstreams. Freeze competing releases. If any SHA changes, rerun validation.
2. Run `docs/jira-173-phase6b-review/sql/01-preflight.sql` read-only plus the dependency checks in `production-dependencies.sql`. Confirm private bucket, policies, function grants, no migration version conflicts, no duplicate Twilio account pairs, and backup/restore readiness. Confirm existing user/device counts and arrange the single customer’s maintenance window. Stop on drift.
3. Enter the maintenance window. Block external access to messaging pages, server actions and mobile conversation/job-message routes at ingress before applying SQL. Include attachment/media routes. Keep inbound webhooks, receipt reconciliation and delivery callbacks running. Record the approved ingress controls and verify direct requests are blocked.
4. With SQL approval, apply only the two pending files above, in order, using the approved migration runner and recording their actual history entries. Verify after each. Never rerun the assignment migration. If a migration fails, stop and inspect transaction state before any retry.
5. With merge approval, merge the reviewed PR head and deploy the backend from the resulting exact main SHA. Confirm both projects are healthy and the deployed SHA matches. Keep messaging ingress restricted during the transition. Execute `sql/02-verify.sql`, check receipts, grants, functions and bucket privacy. Verify authorized office and denied technician API requests using approved test accounts and synthetic data.
6. With separate OTA approval, publish only the iOS production update for the verified Build 11 runtime. Confirm the published group and runtime. Ask the customer to cold-start and relaunch until the new update is active. Keep the old technician path denied. Android and native builds remain excluded.
7. Perform office and assigned-technician device acceptance with synthetic data and a fake provider in an isolated environment. Confirm office inbox, search, unread counts, photo preview, assigned-job composer and denied general history. Verify offline/uncertain sends cannot duplicate. In production use read-only smoke checks unless separately approved test infrastructure exists.
8. Reopen messaging after the authorized checks pass. Monitor errors, receipt reconciliation, upload failures and update adoption. Keep outdated technicians on the denied path until they update. Record evidence and close the P0 separately only after approval.

## Emergency containment

Stop reopening messaging and block its ingress, including web server actions, mobile routes and direct media routes. Preserve inbound processing and reconciliation. Keep restrictive SQL in place. Do not deploy the old unrestricted backend while messaging ingress is open.

If required, the separately reviewed `sql/04-emergency-containment.sql` checks that the restrictive policies exist, retains client write denial and revokes the legacy list RPC. It does not restore broad access or delete receipts. It requires separate SQL approval. The older `sql/03-rollback.sql` restores broad access and is unsuitable for routine rollback. Reconcile uncertain sends by provider SID without resubmitting. Restore service only after a reviewed forward fix and verification.

## Decision

GO for draft review and isolated validation. Production SQL, merge, deployment and iOS OTA remain **NO-GO** until separately approved. Storage service acceptance and the maintenance window are release gates. Phase 6C remains deferred.
