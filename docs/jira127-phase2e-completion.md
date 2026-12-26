# Jira 127 Phase 2E exit review

**P0 · In progress · Phase 3 NO-GO**

The isolated candidate remains local. This pass changed tests and documentation only. No SQL was executed, no migration was changed or run, and no production system, financial provider or customer was contacted.

## Ordinary financial actions

The synthetic integration harness runs the real workspace resolver and server actions with an in-memory Supabase client and entitlement doubles. Owner, administrator and explicitly granted manager each created and edited an estimate, invoice and price-book item. Tests check tenant attribution, line writes and nonzero totals. Ungranted managers, technicians and staff were denied before writes. Revocation and authorization errors denied subsequent writes. The financial administration resolver denied a granted manager.

These tests exercise application logic with simulated persistence. They do not prove the database grants, full entitlement service, actual provider integration or every ordinary action. Existing Phase 2D database and PostgREST evidence remains unchanged.

## Specialized amendments and financial locking

The eight workspace amendment endpoints were exercised with manager, technician and staff identities. All returned 403 before privileged client access. Existing paid/unpaid commit route, execution feature gates, paid planning, #136 tax removal and confirmation tests passed. The #39 commit path retains its separate feature gates and server-derived RPCs. #136 renewal checks bind consent to booking revision, amounts, customer, method and scheduled time.

**Remaining material implementation concern** — In `supabase/migrations/20261226000100_jira127_authorization_candidate.sql`, the `jira127_booking_financial_access` policy grants all row operations for ordinary financial authority. The mixed-table section revokes SELECT and regrants safe columns while preserving existing write grants. The `jira127_guard_booking_financial_write` trigger permits ordinary-authorized changes to financial fields. For a non-mixed booking, a direct authenticated update of `total_cents` or `balance_due_cents` therefore has a path outside the #39/#136 server-derived amendment and shared financial-lock procedures, where existing UPDATE grants allow it. The historical mixed-booking guard does not cover every standalone booking. #136's revision trigger can invalidate consent after an edit, but does not itself reject that edit.

This is a source-level finding based on the candidate and repository reconstruction's default authenticated write grants. No SQL was executed in this pass, so direct-write behavior and current deployed grants are unverified. Prior tests of unauthorized financial users do not establish the boundary for a granted manager.

**Required correction** — Authorize a local migration revision and disposable database testing. Remove direct authenticated writes to protected booking financial and consent fields, including inherited table and column grants, and route legitimate changes through the existing tenant-checked #39/#136 RPCs. Preserve operational field updates and trusted service paths. Verify direct-write denials for owner, admin and granted manager, successful specialized mutations, consent invalidation, concurrent lock behavior and unchanged worker contracts. Review the other mixed-table write grants for the same bypass. Application guards alone cannot enforce the direct database boundary.

## Automatic billing

Synthetic tests execute the canonical billing entry point with a fake database. Renewed collection is scheduled before its due time, disabled rollout denies, completed claims return their receipt, and busy claims fail closed. The authorized collection cron rejects missing credentials and delegates an enabled tenant-scoped job to the canonical worker. No provider was invoked. Existing payment operation and webhook recovery tests passed.

The worker's provider-pending transition, real signature verification, retry and concurrent ledger behavior were not rerun against a database or provider. Existing #39/#136 lock and service-role restrictions were reviewed in repository definitions. Their live enforcement is outside this pass.

## Native operational contracts

Retained local contract tests exercise assigned job detail, manifest and setup fields, price redaction, native completion orchestration, timekeeping routes and per-workspace financial capability resolution. Existing #126 delivery/pickup and native response tests were rerun. These cover shared server contracts used by iOS and Android with synthetic authentication and data. Full persisted delivery, pickup and teardown sequences and physical device acceptance remain unverified.

## Validation

- Focused suite 148/150 passed. The two known baseline failures concern manifest pickup window selection and dashboard widget permission ordering.
- TypeScript 35 baseline errors and 35 candidate errors, with zero new normalized diagnostics.
- Prior PostgreSQL/PostgREST, tenant isolation, revocation and fulfillment projection evidence is retained from Phase 2D. It was not rerun under the no-SQL restriction.
- No generated reconstruction artifacts or unrelated workstreams were added.

## Later phase gates

Phase 3 owns operational payment presentation. Phase 4 owns complete collection workflow validation. Exact production schema parity belongs to Phase 5, physical device acceptance to Phases 5–6, and Muse independent production QA to Phase 6. These pending gates do not independently block Phase 2.

## Decision

NO-GO for Phase 3 until the direct booking financial-write boundary is corrected and verified locally. Matthew's authorization is needed to revise the candidate migration and run disposable database tests under the current restrictions. Phase 3 has not begun.
