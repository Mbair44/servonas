# P0 merge review

## Scope and decision

PR #1251 contains the financial authorization foundation, recovery and required revision-bound amendment safeguards. PR #1252 is stacked and remains separate. This review does not authorize a merge or production action. Recheck the latest split CI run and exact merge SHA before making a merge decision.

## Four workflow investigations

| Workflow | Finding | Disposition |
|---|---|---|
| Financial validation | Fresh historical reset lacks synthetic `public.admin_users`. The full coordinated rehearsal already supplies the legacy platform-admin fixture. | Historical fixture defect. Supply the same fixture to the isolated legacy workflow. Exact-main replay is included in split CI. |
| Exact #39 bundle | Historical bootstrap encounters a later #136 migration referencing the financial snapshot type before the #39 bundle installs it. | Historical bootstrap ordering defect. Defer later migrations in the #39-only disposable test. The full-chain rehearsal separately covers the complete ordering. Exact-main replay is included in split CI. |
| Christmas rehearsal | Identical failure reproduced locally on exact main and candidate. The historical offer uses the real clock and expired December 22, 2026. | Obsolete CI fixture. Replay the offer within its valid period in a rolled-back local transaction. Keep the production expiry unchanged. The complete targeted PostgreSQL harness passed locally. |
| Browser build | Exact-main and candidate browser comparisons had the same two failures and no new failures in the prior run. The Next.js build passed. | Existing browser assumptions. Retain browser comparisons and investigate material checkout failures before merge. A matching failure alone does not establish safety. |

The historical reset and #39 exact-main reproductions run on disposable CI runners against pinned main `98d88e603d38b45fcf211d586a2be9b7651c59d3`. No production database is involved. The normalized 555-file rehearsal remains evidence for the earlier candidate. The stacked rehearsal covers 556 files.

## Financial and security review

Reviewed the live membership and permission checks, financial field boundaries, collection idempotency and lock order, revision-bound delivery and Smart Upsell contracts, authorization invalidation, recovery evidence and notification dispatch. The collection contract checks pending payment operations and reconciles booking, invoice, job and ledger projections. The revision contracts share the booking financial lock. Failure delivery resolves consent before sending and uses durable claim identities with conservative handling of uncertain outcomes. Dispatch remains opt-in. These observations depend on the synthetic database and application evidence and do not establish production catalog equivalence or physical-device acceptance.

The release hold now requires both an explicitly approved exact main SHA and the verified schema marker before a production build can run. Missing configuration holds the build. This deliberately holds subsequent main builds until separately approved. The marker is an operator assertion, not a database check. Verify the target catalog before setting it. No Vercel settings have been changed.

## Owner release sequence

1. Review #1251 and its latest CI, including the exact-main reproductions, financial PostgreSQL/PostgREST checks and browser dispositions. Require separate merge approval. Confirm the production project uses the repository ignore command and no overriding build path, deployment hook or independent automation can activate the new code.
2. Keep the new main build held. Merge #1251 only after approval and verify the previous deployment remains active. Record the actual merge SHA. Do not activate the stacked PR or change #1246.
3. Under separate production authorization, obtain a catalog and backup checkpoint. Verify the deployed migration history and signatures, grants, RLS, triggers, constraints and extensions. Reconcile the historical 20261223190034 / repository 20261223184053 mapping only after verifying definitions. Do not rerun that historical migration.
4. Apply the seven P0 migrations in the exact filename order listed in [migration-sequence.md](migration-sequence.md). Verify each dependency and synthetic-equivalent contract against the approved environment. Keep notification delivery and reminder activation disabled unless separately authorized. Do not apply the stacked outbox migration yet.
5. Verify compatibility with the still-active application and the new schema. Set `FINANCIAL_INTEGRITY_SCHEMA_READY=20261226172117` and `FINANCIAL_INTEGRITY_APPROVED_COMMIT` to the exact approved merge SHA only after owner authorization. Trigger the approved build for that SHA through the authorized release process. The ignore command must return 1 for that exact SHA. Confirm the deployed SHA and run the authorized smoke tests.
6. Complete physical iOS/Android acceptance and Muse independent production QA. Record separate acceptance for #127 and #183. Keep all tickets open pending owner decisions. Review #1252 separately after #1251, rebase if needed, then apply its outbox migration before activating its application changes.
7. Supersede #1246 only after #1251 has been reviewed and accepted as the replacement, its required checks and rollback plan are confirmed, and Matthew explicitly approves supersession. Leave #1246 unchanged until then.

Rollback holds further builds and returns traffic to the verified compatible previous deployment. Preserve ledger, authorization and audit history. If old code is incompatible or financial operations have occurred, stop new entry points and use a reviewed forward fix. Never automatically reverse payments or rewrite migration history. A schema marker alone cannot establish rollback safety.

## Follow-up from the repaired historical reset

The reset exposed further legacy assertions. The #127 fixture now supplies an authorized collection actor and actual successful ledger evidence. Direct-read checks exercise the authenticated role and accept either denied table grants or restrictive RLS. The #126 fixture now uses the existing assignment, lifecycle and physical-return contracts. A completion-trigger incompatibility was found and corrected with a narrowly matched, internal derived-metric exception tied to the completed job and assigned employee. Direct writes remain guarded. The local #126 and #127 behavioral assertions and fresh full migration rehearsal passed.

The legacy employee-onboarding fixture initially expected a second employee to be linked before that membership was inserted. Its later scenarios also assumed removal of a pre-existing membership and deletion despite workforce history. The corrected isolated fixture now preserves these records and tests the intended invitation and profile conflict checks. It passed locally. The collection concurrency fixture also now uses each tenant's owner for its own job, and checks committed results as the fixture owner after authenticated concurrent calls. A proposed broad financial table grant was rejected by automatic review because of exposure risk. No such grant was applied.

## Main advancement

Main advanced to `d540687642b8aaab7f44d1013009a8347f11963f` through #1253 during validation. The local integration preserves its verified checkout reuse path and the candidate's financial review and revision checks. The production build hold remains in place. Re-run split CI against the updated main before a merge decision. The pinned historical reproduction still uses 98d88e60.
