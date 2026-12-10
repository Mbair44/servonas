# Ticket #39 Release Candidate Runbook

Status: release candidate preparation only. Release 1 remains NO-GO until the
outstanding browser and payment acceptance gates are completed and Matthew
approves production execution.

## Candidate integration

- Candidate checkpoint before mainline integration: `ticket39-final-candidate-28ef0f1`
- Integrated candidate: `e537d2d4f7bce728b6d4def2f38b032e0d9c1ba6`
- Integrated current `origin/main`: `3badbcdf67fb26d7b8960c5799bf9974f4f3c7d9`
- Mobile acceptance remains outstanding because the local storefront stalled
  while loading availability after date selection; setup pricing was not
  claimed from that attempt.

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

## Local-only rehearsal adjustment

The disposable rehearsal temporarily renamed these mainline files to avoid a
local collision with the historical bootstrap chain:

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

## Rollback and activation safety

Do not roll back by rewriting migration history. Stop before the next migration
if a preflight or postflight assertion fails, preserve the returned SQL output,
and use a reviewed forward-fix migration. Leave the new per-product setup gate
disabled in production initially; activation requires separate approval and
verified Copper State Bounce tax configuration. Disabling the gate does not
alter accepted setup snapshots, invoices, or fulfillment records.

Production execution remains Matthew's responsibility.
