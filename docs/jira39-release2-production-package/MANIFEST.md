# Jira #39 Release 2 production package

This package contains eight Release 2 Phase 5 migration bodies. The colliding
00600 and 00700 bodies are included under unique unapplied versions
`20261211000100` and `20261211000200`. It intentionally excludes Release 1
migrations and Jira #126
migrations. Matthew must confirm that prerequisite evidence migrations
`20261210000600` and `20261210000700` are already present before execution.

Approved execution is `combined.sql` only. It wraps the eight unapplied Release 2
migration bodies in one transaction and prevents production traffic from seeing
the temporary 01100 function definitions. The individual migration files are
included for auditability and checksum verification; do not execute them
separately.

Individual body order inside the atomic bundle:

1. `20261211000100_ticket39_setup_amendment_evidence.sql`
2. `20261211000200_ticket39_amendment_evidence_write_paths.sql`
3. `20261210000800_ticket39_atomic_setup_amendment_commit.sql`
4. `20261210000900_ticket39_amendment_inventory_revalidation.sql`
5. `20261210001000_ticket39_shared_financial_lock.sql`
6. `20261210001100_ticket39_refund_claim_and_payment_lock.sql`
7. `20261210001200_ticket39_server_derived_amendment_commit.sql`
8. `20261210001300_ticket39_production_compatibility_remediation.sql`

Run `preflight.sql` first and stop if any prerequisite is absent or any function
identity differs. Execute only `combined.sql` after Matthew’s review. Run
`post-migration.sql` after the transaction and before enabling any feature gate.
No production execution was performed.
