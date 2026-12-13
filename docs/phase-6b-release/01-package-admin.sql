\set ON_ERROR_STOP on
-- Batch 1: additive package administration and recovery reporting.
-- Run outside an enclosing transaction; each migration controls its own DDL.
do $$ begin
  if to_regclass('public.rental_bundles') is null then raise exception 'Missing public.rental_bundles; apply/verify rental bundle foundation first'; end if;
  if to_regclass('public.inventory_items') is null then raise exception 'Missing public.inventory_items'; end if;
  if to_regclass('public.jobs') is null then raise exception 'Missing public.jobs; cannot apply reschedule safeguard'; end if;
end $$;
\ir ../../supabase/migrations/20261202000600_rental_bundle_inventory_admin.sql
\ir ../../supabase/migrations/20261202000700_rental_inventory_recovery_report.sql
\ir ../../supabase/migrations/20261202000800_transactional_rental_package_admin.sql
\ir ../../supabase/migrations/20261203000200_safe_rental_reschedule_keep_pricing.sql
