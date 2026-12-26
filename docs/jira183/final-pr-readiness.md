# Jira #183 final PR readiness

Candidate `a8aa4a1540a1af60cffd206511c71d729e58a8ca` on
`codex/jira183-phase2-reconciliation`. Formal acceptance remains **0/30**.
This report changes documentation only. Build 12 and its testing selector remain
available for future use. No preview project, deployment, build, production
write or provider communication was initiated.

## Recommendation

**GO for owner review of a PR when Matthew authorizes its creation. NO-GO for
production activation or migration application.** A review PR should carry the
open gates below. No PR was created in this pass.

## Evidence retained

* `tests/jira183*.test.ts` rerun locally, 18/18 passed, including authenticated
  HTTP webhook retry and native API role boundaries.
* `scripts/test-jira183-postgres.sh` and
  `scripts/test-jira183-notifications-postgres.sh` rerun successfully on
  disposable PostgreSQL. They cover shared claims, amendment races, invoice
  projection, ledger/receipt replay, role checks, consent suppression and
  concurrent notification claims. Delivery providers are stubbed in these tests.
* Prior approved Stripe test-mode hosted recovery and signed local webhook replay
  used the synthetic rental account ending k1V4SN. Prior tax/receipt replay
  passed 9/9. See the [tracker](acceptance-tracker.md) and
  [sandbox runbook](stripe-sandbox-runbook.md). No new Stripe payments were made.
* Prior root and mobile TypeScript passed. Full-suite comparison recorded
  2,991 passed, 86 failed, 15 skipped versus baseline 2,966 passed, 98 failed,
  15 skipped. The 86 failing names and normalized first errors matched baseline.
  Focused financial/tenant rerun matched 23 failures on both revisions.
  This is baseline evidence, not a blanket waiver. See
  [focused dispositions](focused-baseline-disposition.md).
* Local native API and TypeScript checks do not establish installed-device
  acceptance. Build 12 remains installed with its selector, and no preview OTA
  or backend was published. Do not exercise synthetic financial writes in the
  production-channel app. Native candidate UI and actual provider receipt remain
  manual or separately authorized gates.

## Material release gates

1. **Migration safety** — local PostgreSQL 17 targeted rehearsal passed all
   three candidate migrations against a catalog-derived subset of 14 production
   tables and 423 columns, with internal foreign keys, unique indexes, selected
   helpers, 46 existing booking/job/payment trigger definitions and 29 existing RLS
   policies. New tables have RLS enabled and no authenticated SELECT, and RPC
   grants were checked. The extended run used no production rows. The existing reconciliation
   trigger was already present in the subset, and 45 other trigger definitions
   were installed before the migrations. Policy helper definitions were included. It omits
   external foreign keys, other table dependencies, exact production grants and
   full runtime trigger effects. It proves targeted DDL compatibility, not
   complete production equivalence. The original fixture and scripts are in
   `/private/tmp/jira183-*-rehearsal.sh` and
   `/private/tmp/jira183-targeted-run.sh`; they are local scratch files.
   A stronger rehearsal can use the existing local PostgreSQL 17 at no paid
   infrastructure cost. Reconstruct the remaining schema dependencies, grants,
   policies and triggers from authorized catalog metadata, seed synthetic rows,
   then exercise payment, refund projections, amendments, tenant denial and
   notification suppression. Alternatively use an authorized sanitized schema
   dump locally. Neither requires production row export or a new Supabase
   project. Full equivalence and runtime behavior remain unproven until done.
   Review generic job activity and booking push/final-tax trigger effects before
   release. The prior full historical replay hit the disposable storage bucket
   grants mismatch. Do not restart it or change historical migrations.
2. **Financial dependency boundaries** — #127 must confirm active membership,
   financial permissions and technician redaction across affected APIs. #136
   must confirm amendment locking, revision/authorization invalidation and
   tax/ledger preservation. The deployed legacy add-on RPCs have confirmed
   generated-column (428C9) and partial-index conflict (42P10) defects and a
   manager policy mismatch. These are existing add-on paths. Keep those paths
   out of the #183 release unless the owning tickets resolve and validate them.
   Do not assume combined amendment release is safe. See
   [focused findings](focused-release-findings.md).
3. **Owner and Muse** — review the [30-point matrix](final-acceptance-matrix.md)
   and [controlled production checklist](manual-production-acceptance.md).
   Actual delivery, production behavior, native UI and acceptance remain open.
   No communication or payment is authorized by this report.

## Release boundary and sequencing

Reconcile production migration history with repository names and versions before
any apply. The read-only catalog review found 46 entries, 39 name matches with
different versions and one unmatched hotfix. Do not run an unrestricted push.
See [schema comparison](preflight-production-schema.md). After separate approval,
verify backup/PITR and schema prerequisites, then apply only the following in
order after successful rehearsal.

1. `20261226001333_jira183_failure_reconciliation.sql`
2. `20261226003122_jira183_booking_payment_projection.sql`
3. `20261226032522_jira183_failure_notifications.sql`

Deploy compatible server code only with notification dispatch disabled. The
runtime gate `JIRA183_FAILURE_DELIVERY_MODE` must remain non-live and the
database activation control inactive. Verify schema, grants, tenant denial,
projections, webhook health and empty unexpected delivery queues. Enable
notifications only with separate owner authorization and recipient/consent
checks. Existing Build 12 does not establish candidate UI acceptance.
No OTA, native build or push is included in this recommendation.

If rollback is needed, disable delivery under authorized change control, inspect
in-flight and uncertain submissions, and roll application code back only to a
schema-compatible version. Preserve financial and delivery evidence. Do not
drop additive tables, reverse charges or backfill historical jobs as routine
rollback. Escalate financial discrepancies for separate review.

## Owner decisions

Approve PR creation separately. Confirm #127/#136 dependency boundaries and
the rehearsal sign-off owner. Separately authorize any migration, deployment,
controlled production scenarios, actual provider delivery and activation.
No historical repair is included.

## PR base and cost controls

The remote main observed before PR creation is `133f65a6` (Jira #38),
advancing from the candidate base `3bf0114e`. The changed path sets do not
overlap. GitHub CI must still validate the merge result. The candidate branch
is explicitly disabled in `vercel.json` to avoid its automatic preview.
No Build 12 changes are included.
