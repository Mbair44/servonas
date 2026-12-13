\set ON_ERROR_STOP on
-- Batch 3: setup service, delivery, manifests, reporting and landing-page fields.
-- Apply only after Batch 1 and Batch 2 verification. Do not enable checkout gates.
do $$ begin
  if to_regclass('public.inventory_items') is null then raise exception 'Missing inventory_items'; end if;
  if to_regclass('public.business_website_settings') is null then raise exception 'Missing business_website_settings'; end if;
end $$;
\ir ../../supabase/migrations/20261203000700_smart_upsell_package_targets.sql
\ir ../../supabase/migrations/20261203000800_rental_delivery_rules.sql
\ir ../../supabase/migrations/20261203000900_rental_delivery_rule_zone_overrides.sql
\ir ../../supabase/migrations/20261203001000_rental_setup_service.sql
\ir ../../supabase/migrations/20261203001100_rental_setup_product_overrides.sql
\ir ../../supabase/migrations/20261204000100_rental_setup_checkout_integrity.sql
\ir ../../supabase/migrations/20261204000200_rental_equipment_manifest.sql
\ir ../../supabase/migrations/20261204000300_rental_performance_reporting.sql
\ir ../../supabase/migrations/20261204000400_rental_landing_page_configuration.sql
