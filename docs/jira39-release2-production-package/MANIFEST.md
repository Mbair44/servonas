# Jira #39 Release 2 production package

This package contains only Release 2 Phase 5 migrations `20261210000800` through
`20261210001300`. It intentionally excludes Release 1 migrations and Jira #126
migrations. Matthew must confirm that prerequisite evidence migrations
`20261210000600` and `20261210000700` are already present before execution.

Preferred execution is `combined.sql`, which wraps the six unapplied Release 2
migration bodies in one transaction and prevents production traffic from seeing
the temporary 01100 function definitions. Use the individual files only if
Supabase SQL Editor cannot execute the combined transaction, and only after a
reviewed maintenance window.

Individual execution order:

1. `20261210000800_ticket39_atomic_setup_amendment_commit.sql`
2. `20261210000900_ticket39_amendment_inventory_revalidation.sql`
3. `20261210001000_ticket39_shared_financial_lock.sql`
4. `20261210001100_ticket39_refund_claim_and_payment_lock.sql`
5. `20261210001200_ticket39_server_derived_amendment_commit.sql`
6. `20261210001300_ticket39_production_compatibility_remediation.sql`

Run `preflight.sql` first and stop if any prerequisite is absent or any function
identity differs. Execute each migration separately in Supabase SQL Editor;
do not rely on a migration ledger. Run `post-migration.sql` after each review
and before enabling any feature gate. No production execution was performed.
