# Coordinated migration inventory

Local rehearsal uses the repository history in filename order on a disposable PostgreSQL 17 cluster. The full chain includes test fixtures for Supabase facilities. It cannot establish exact production catalog equivalence.

| Order after existing history | Candidate | Scope |
|---|---|---|
| 1 | `20261226000100_jira127_authorization_candidate.sql` | Financial authorization, field boundaries, collection and authorization notification trigger |
| 2 | `20261226001333_jira183_failure_reconciliation.sql` | Verified failure evidence, leases and reconciliation |
| 3 | `20261226003122_jira183_booking_payment_projection.sql` | Canonical booking/job projection and revision-bound checkout claim |
| 4 | `20261226004500_jira136_authorization_reminder_candidates.sql` | Disabled reminder draft, deduplicated queue and suppression |
| 5 | `20261226032522_jira183_failure_notifications.sql` | Failure incidents, delivery claims and dashboards |

The #127 collection function references the #183 projection at runtime. Apply the full dependency set before enabling callers. Existing #39 shared lock and #136 authorization migrations precede these candidates. The local full chain normalizes duplicate historical versions for the disposable harness only. Never use that normalization as a production migration plan.

The prior catalog report maps production version `20261223190034` to `20261223184053_jira136_confirmation_conflict_fix.sql`. Compare deployed function definitions and migration content under separate authorization before repairing history. Do not rerun the deployed migration or change production history here. The [prior metadata comparison](../jira183/preflight-production-schema.md) is name-based evidence only.

Before any approved release, compare function signatures, grants, RLS, trigger order, constraints and extension availability against the target catalog. Rehearse the exact forward sequence and concurrency with synthetic data. Keep notification activation disabled until authorized. Roll back application traffic by disabling new entry points, preserving ledger and audit records. Use reviewed forward fixes for schema and recorded financial events. Never reverse financial records automatically.

## Authorized local contract additions

After the five coordinated migrations above, apply in order

6. `20261226170545_jira136_revision_bound_delivery_contract.sql` — customer-confirmed delivery changes.
7. `20261226172117_jira136_smart_upsell_revision_checkout.sql` — Smart Upsell receipt, revision staging and atomic settlement.

The rehearsal script `scripts/rehearse-financial-integrity-local.sh` creates an isolated PostgreSQL 17 cluster, applies the normalized historical chain and runs synthetic contract fixtures. It does not change the repository's historical migration files. Review deployed catalog equivalence and the 20261223190034 mapping separately before any release. Preserve audit and payment records on rollback and use forward fixes.

8. `20261226175746_jira136_updated_confirmation_outbox.sql` — stacked #136 only. Adds a private, revision-deduplicated confirmation outbox and an authorized atomic commit wrapper. The worker requires explicit delivery configuration and remains disabled by default. The migration and a synthetic opt-in/replay fixture passed on a disposable copy of the 555-file schema. A fresh 556-file normalized rehearsal also passed, including the opt-in/replay fixture.
