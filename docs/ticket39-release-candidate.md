# Ticket #39 Release Candidate Runbook

Status: release candidate preparation only. Release 1 remains NO-GO until the
outstanding browser and payment acceptance gates are completed and Matthew
approves production execution.

## Candidate integration

- Candidate checkpoint before mainline integration: `ticket39-final-candidate-28ef0f1`
- Integrated candidate: `1fde990d370aeb52a27fe167ec2679afb851249d`
- Integrated current `origin/main`: `3badbcdf67fb26d7b8960c5799bf9974f4f3c7d9`
- Mobile acceptance remains outstanding because the local storefront stalled
  while loading availability after date selection; setup pricing was not
  claimed from that attempt.

## Rehearsal evidence

Fresh disposable bootstrap reached migration execution but stopped before the
Ticket #39 migrations because of this pre-existing version collision:

```text
MigrationApplyError: duplicate key value violates unique constraint
"schema_migrations_pkey"
Key (version)=(20261209000100) already exists.
```

The conflicting files are `20261209000100_booking_amendment_persistent_lifecycle.sql`
and local-only renamed `20261209000100_timekeeping_employee_settings_read.sql`.
The wrapper stopped the fresh stack; no retained acceptance database or hosted
database was changed. Fresh bootstrap therefore reached the collision, but an
incremental upgrade rehearsal is BLOCKED until Matthew reviews migration
identity history. No production upgrade safety claim is made.

The local compatibility rename is not a proposed release migration and must not
be copied to the hosted project.

The wrapper also creates `supabase_migrations.seed_files` in the disposable
historical baseline because Supabase CLI 3.5.0 queries that bookkeeping table
before creating it when the historical baseline is first. This is local-only
and is not a production migration.

The reusable wrapper now disables automatic seed execution and applies the
fixture explicitly with bounded `psql -v ON_ERROR_STOP=1`, then verifies both
synthetic tenants and Tenant A setup settings through committed database rows.
It also disables top-level local analytics in the generated project config.

The explicit-fixture implementation was not able to complete a new run in this
increment because Docker/Postgres subsequently remained unhealthy at
`Starting database...` before migration execution. This is a local runtime
resource-health blocker, separate from the former seed stall. No retained
Release 1 or Release 2 database was modified.

After that correction, a fresh run executed every migration, including all ten
Ticket #39 files, but remained at `Seeding data from supabase/seed.sql` until
the bounded 180-second command timeout. The PostgreSQL log contained no seed
SQL error. A separate 600-second bounded run was stopped at the same seed
stage. Migration execution is therefore PASS; complete fresh bootstrap remains
BLOCKED by the local seed-stage stall.

## Engineering comparison

Using Node 24 and the identical command
`pnpm exec tsx --test --test-reporter=tap tests/*.test.ts`:

- Clean main `3badbcdf`: 2,329 total; 2,306 passed; 11 failed; 12 skipped; exit 1.
- Candidate `1fde990d`: 2,373 total; 2,349 passed; 12 failed; 12 skipped; exit 1.
- The 11 clean-main failures match by test identity.
- The sole candidate-only failure was a stale Jira #126 assertion for the old
  `operation_id_fkey` embed. It now asserts the verified tenant-scoped
  relationship; focused Jira #126 and receipt tests are 12/12.

The earlier 32-test inventory difference is superseded by this final identical
run: current-main additions are present in the integrated candidate.

## Required local configuration

Production must initially leave all new setup gates disabled. Local acceptance
uses the documented Tenant A-only values:

```text
SETUP_SERVICE_CHECKOUT_ENABLED=true
SETUP_SERVICE_PER_PRODUCT_ENABLED=true
STANDALONE_PACKAGE_CHECKOUT_ENABLED=true
MIXED_PACKAGE_CHECKOUT_ENABLED=true
*_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001
```

Production activation requires Matthew's approval and verified Copper State
Bounce tax configuration. Existing accepted setup snapshots and invoices remain
valid when the feature is disabled.

## Proposed Jira #39 migration order

Run these files in lexical order, using the exact filenames below:

1. `20261209001001_ticket39_mixed_setup_rpc_reconciliation.sql`
2. `20261209001002_ticket39_setup_snapshot_field_reconciliation.sql`
3. `20261209001003_ticket39_allocator_rental_date.sql`
4. `20261209001004_ticket39_allocator_booking_identity.sql`
5. `20261209001005_ticket39_setup_aggregate_filter.sql`
6. `20261210000100_fix_mixed_invoice_setup_quote_handoff.sql`
7. `20261210000200_fix_mixed_invoice_subtotal_reconciliation.sql`
8. `20261210000300_fix_mixed_invoice_booking_subtotal_contract.sql`
9. `20261210000400_fix_mixed_invoice_line_discount_nulls.sql`
10. `20261210000500_fix_mixed_invoice_taxable_subtotal_fallback.sql`

Do not rename, delete, or replay a migration that has already been applied to
the hosted project. Review the deployed object definitions first. These files
replace related RPC definitions in dependency order; later files are the final
invoice reconciliation definitions.

### Production SQL package correction

The current SQL package is `/private/tmp/ticket39-production-sql.zip`.
`SQL-02-capture-function-backup.sql` inserts into
`ticket39_rollout_backup.functions` (not the schema), revokes access to the
backup schema and table from `public`, `anon`, and `authenticated`, clears any
prior backup, captures exactly three current definitions with signatures,
hashes, owners, security-definer flags, and routine grants, and fails unless
all three were captured. It must be rerun for each rollout; stale rows are
never reused.

The ten migrations affect only these backed-up functions:

- `public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)`
- `public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)`
- `public.create_mixed_booking_invoice(uuid,uuid)`

`SQL-10-atomic-all-migrations.sql` performs compatibility assertions inside
the outer transaction, after all ten replacements and before its single final
`COMMIT`. `SQL-99-rollback.sql`
restores the captured definitions and grants, then verifies restored hashes,
ownership, security-definer state, and routine privileges. It uses SQL/PLpgSQL only and
is executable in the Supabase SQL Editor.

No application-wide maintenance switch was found. The repository contains no
implemented checkout/booking/invoice/reservation pause configuration. Matthew
must use an approved deployment or edge-control mechanism to reject new
mutation requests while leaving webhook ingestion and reconciliation active.
Do not disable webhooks, event persistence, or reconciliation workers. Drain
in-flight mutations, execute the package, verify it, then resume new
mutations and reconcile events received during the window.

## Local-only rehearsal adjustment

The disposable rehearsal temporarily renamed these mainline files to avoid a
local collision with the historical bootstrap chain:

- `20261209000100_timekeeping_employee_settings_read.sql` →
  `20261209000101_timekeeping_employee_settings_read.sql`
- `20261208000300_mobile_push_receipt_reconciliation.sql` →
  `20261208000301_mobile_push_receipt_reconciliation.sql`
- `20261208000400_mobile_push_rpc_privilege_hardening.sql` →
  `20261208000401_mobile_push_rpc_privilege_hardening.sql`
- `20261209000500_mobile_push_receipt_acl_and_diagnostics.sql` →
  `20261209000501_mobile_push_receipt_acl_and_diagnostics.sql`

These renames are not release migrations. The hosted migration identities must
remain unchanged. Any local collision workaround must stay outside the release
package.

## Matthew's read-only production preflight

Run in the NRS Rentals Supabase SQL Editor only after selecting the intended
project. These statements do not write data.

```sql
-- Migration ledger, when present.
select table_schema, table_name
from information_schema.tables
where table_schema in ('supabase_migrations', 'extensions')
  and table_name in ('schema_migrations', 'migrations')
order by 1, 2;

-- Relevant deployed function signatures and definitions.
select n.nspname as schema_name,
       p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'create_completed_job_invoice',
    'ensure_rental_booking_job',
    'calculate_rental_booking_quote',
    'reserve_rental_booking_inventory'
  )
order by p.proname, arguments;

-- Required columns and setup/invoice contract fields.
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'bookings', 'booking_items', 'booking_setup_selections',
    'invoices', 'invoice_line_items', 'inventory_reservations'
  )
order by table_name, ordinal_position;

-- Grants and RLS posture.
select table_schema, table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'bookings', 'booking_items', 'booking_setup_selections',
    'invoices', 'invoice_line_items', 'inventory_reservations'
  )
order by table_name, grantee, privilege_type;

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'bookings', 'booking_items', 'booking_setup_selections',
    'invoices', 'invoice_line_items', 'inventory_reservations'
  )
order by tablename, policyname;

-- Tenant setup configuration and deposit defaults.
select id, name, setup_service_enabled, per_product_setup_enabled,
       rental_deposit_percent
from public.businesses
where id in (
  '39a00000-0000-4000-8000-000000000001',
  '39b00000-0000-4000-8000-000000000002'
);
```

Matthew should compare the returned definitions and policies with the release
review artifacts before manually running any proposed migration. If no
migration ledger exists, deployed function definitions, columns, grants, RLS
policies, and prerequisite rows are the authoritative verification surface.

## Read-only post-migration verification

Matthew should run these checks after each approved migration package. They do
not modify production data:

```sql
-- No duplicate migration versions in a ledger, when available.
select version, count(*)
from supabase_migrations.schema_migrations
group by version
having count(*) > 1;

-- Accepted financial snapshots and reservation counts remain stable.
select b.id, b.total_cents, b.subtotal_cents, b.tax_cents,
       b.amount_paid_cents, b.balance_due_cents,
       count(distinct ir.id) as reservation_rows
from public.bookings b
left join public.inventory_reservations ir on ir.booking_id = b.id
where b.business_id = '39a00000-0000-4000-8000-000000000001'
group by b.id, b.total_cents, b.subtotal_cents, b.tax_cents,
         b.amount_paid_cents, b.balance_due_cents
order by b.created_at;

-- Invoice idempotency surface: one invoice per completed job/booking.
select booking_id, count(*) as invoice_count,
       sum(total_cents) as invoice_total_cents
from public.invoices
where business_id = '39a00000-0000-4000-8000-000000000001'
group by booking_id
having count(*) <> 1;

-- Setup snapshots remain immutable and attributable to accepted bookings.
select booking_id, setup_principal_cents, setup_tax_cents,
       minimum_adjustment_cents, accepted_at
from public.booking_setup_selections
where business_id = '39a00000-0000-4000-8000-000000000001'
order by accepted_at;
```

If any named table or column differs in the deployed schema, stop and use the
preflight object-definition queries to adapt the verification; do not infer
equivalence or issue an ad hoc production write.

## Rollback and activation safety

Do not roll back by rewriting migration history. Stop before the next migration
if a preflight or postflight assertion fails, preserve the returned SQL output,
and use a reviewed forward-fix migration. Leave the new per-product setup gate
disabled in production initially; activation requires separate approval and
verified Copper State Bounce tax configuration. Disabling the gate does not
alter accepted setup snapshots, invoices, or fulfillment records.

Production execution remains Matthew's responsibility.

## Historical tax correction

Candidate `39fdeb586b7f4cfab973c4f85f62698d5dd72577` updates
`20261210000500_fix_mixed_invoice_taxable_subtotal_fallback.sql`. When the
accepted quote lacks `taxableSubtotalCents`, the final invoice RPC now derives
the taxable subtotal from accepted snapshot lines, subtracting nullable
discounts and excluding non-taxable lines. It no longer falls back to the full
booking subtotal. Focused Jira #39 tax, setup, mixed checkout, invoice,
reservation, and tenant tests passed 47/47; TypeScript and ESLint passed.
