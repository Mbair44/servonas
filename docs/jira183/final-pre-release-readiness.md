# Jira #183 final pre-release readiness

Candidate `a8aa4a1540a1af60cffd206511c71d729e58a8ca` on `codex/jira183-phase2-reconciliation`. Formal acceptance remains **0/30**. Implementation scope is frozen.

## Recommendation

**NO-GO for PR creation pending the gates below.** This is a readiness recommendation for Matthew, not authorization to release. Production release and provider delivery remain separately gated.

## Validation evidence

* Docker access was approved and confirmed against server 28.0.4. The full Supabase CLI rehearsal normalized 555 migrations but failed twice during initial database schema setup, before any migration was applied. PostgreSQL logs showed authentication timeouts during initialization. An earlier complete rehearsal applied 554 migrations and reported 658 public functions checked, 26 errors, 40 warnings and zero skipped. That earlier run did not include the notification migration.
* The final isolated socket rehearsal stopped at
  `20260723000300_epic_5_checkpoint_3_job_idempotency.sql:41` with
  `permission denied for table buckets`. The bare-container bootstrap created
  storage tables under the Supabase administrator and the replay ran as
  postgres. Earlier attempts encountered missing Auth bootstrap columns,
  search-path-dependent policy rendering, and an unexpected execution grant
  under the alternate owner role. The historical environment remains
  unreconciled. No historical migrations were modified. Per owner direction,
  troubleshooting stopped. The 555-migration replay and the new full-chain
  lint remain unverified. A socket-only replay would not establish Supabase
  CLI bookkeeping or the complete service stack.
* Re-ran `scripts/test-jira183-postgres.sh` and `scripts/test-jira183-notifications-postgres.sh`. Both passed against disposable local PostgreSQL. Coverage includes concurrent claims, stale amendment rejection, canonical receipt uniqueness, invoice-backed replay, tax/ledger projections, role checks and notification deduplication. Provider calls in the notification fixture were stubbed.
* Re-ran the local notification, authenticated webhook/native HTTP and navigation tests. All 13 tests passed. Prior candidate root and mobile TypeScript checks passed. Prior approved Stripe test-mode hosted recovery and signed webhook replay passed using the account ending k1V4SN. Prior tax and receipt replay tests passed 9/9.
* Prior full suite recorded 2,991 passed, 86 failed and 15 skipped. The detached baseline recorded 2,966 passed, 98 failed and 15 skipped. All 86 failing names and normalized first errors matched. See [individual triage](preflight-test-triage.md). This does not prove all affected behavior safe.
* A diagnostic rerun of eight #171 test files with Node module mocking enabled yielded four passing and five failing tests. Remaining failures include missing fixture dependencies and workflow-policy mocks. Financial-adjacent cases include a Smart Upsell deposit assertion of 4,625 versus 5,005 cents and a service tax classification fixture failure. The #183 recovery fixtures pass independently. Review whether these older paths affect the release before waiving any failure.
* See [database lint triage](preflight-database-triage.md) for all 26 reported errors. Financial, inventory, tenant and SMS trigger findings need behavioral review. Warning details were not recorded in the prior scan.
* [Production schema metadata comparison](preflight-production-schema.md) is read-only. It found 46 recorded migrations and substantial version drift. No production business records were queried. Exact DDL compatibility and data-dependent constraints still need a sanitized production-schema clone rehearsal.
* [Acceptance review](preflight-acceptance.md) covers all 30 criteria and proposed Matthew/Muse verification. [Provider and native checklist](preflight-provider-and-native.md) specifies the controlled tests. No actual push or SMS was sent.

## Scope coordination

#173 owns dashboard layout and mobile experience. Its local dashboard access helper and office screen already link to financial failures. #127 owns financial authorization and technician operational redaction. Review changes to the role helper and mobile API together with those candidates before release. Relevant references include `docs/jira-173-phase6b-review/COORDINATION.md`, `lib/access.ts`, `lib/mobileApi.ts` and `20261212000100_jira127_operational_payment_summary_v2.sql`. Local branch references exist for both tickets. GitHub issue searches did not return matching Jira titles, so current remote review status and merge sequencing remain unverified.

## Provider and device gates

Matthew must approve the exact test device, test phone, sender, window and message count before any real delivery. Synthetic consent suppression and replay passed with stubbed providers. Expo acceptance does not prove device delivery. Twilio test credentials do not deliver SMS. Existing installed store builds have unknown candidate JS and runtime versions. A compatible installed development client with Metro is preferred. A new native build is needed only if the runtime or installed binary is incompatible. No EAS build, OTA or Vercel preview was requested.

## Proposed release sequence

1. Resolve the full-chain rehearsal and production schema drift. Review financial and tenant-adjacent lint and test failures, including any actual runtime defects. Rehearse the three candidate migrations on a sanitized current production-schema clone with existing grants, triggers and representative synthetic data. Record exact results and sign-off.
2. Review the candidate and all acceptance rows with Matthew and Muse. Coordinate #127 and #173 interfaces. Prepare a PR only after separate approval.
3. After separate migration authorization, verify backup/PITR and migration history. Apply in order `20261226001333_jira183_failure_reconciliation.sql`, `20261226003122_jira183_booking_payment_projection.sql`, then `20261226032522_jira183_failure_notifications.sql`. Reconcile version differences first. Do not use an unrestricted migration push. Confirm the notification control remains inactive.
4. After separate deployment approval, release compatible server code with delivery disabled. Validate API compatibility and financial projections. Release compatible mobile JS or a separately approved native build only if needed.
5. With separate provider approval, run one controlled synthetic push and SMS test and verify receipt, consent suppression and replay. Obtain explicit approval before global delivery activation. The runtime gate and database activation timestamp both control dispatch. SMS also requires its delivery gate and explicit marketing consent. Never enable historical sends.

## Rollback and smoke tests

* Stop new delivery by disabling the runtime gate and deactivating the database control under authorized change control. Account for in-flight submissions and uncertain outcomes before any manual resend.
* Roll back application code only to a version compatible with the additive schema. Preserve financial and notification evidence. Do not drop tables or reverse payments as a routine rollback. Escalate any financial discrepancy for separate review.
* Post-release read-only checks should verify schema, RLS, function grants, tenant denial, authorized financial view, existing booking and job status, and absence of unexpected pending deliveries. A synthetic sandbox payment, replay and actual provider receipt require their respective approvals. Monitor webhook failures, reconciliation backlog, outbox errors and uncertain deliveries.
* Historical audit SQL remains read-only. No historical repair or CSB Job #139 mutation is authorized.

## Production boundary

Only catalog metadata was inspected through the connected database interface. No production migration, repair, charge, communication, push, PR, merge or deployment was performed. Local documentation changes are uncommitted for review.
