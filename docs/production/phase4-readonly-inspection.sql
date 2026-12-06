-- Phase 4 consolidated read-only production inspection.
-- Returns schema metadata and aggregate configuration facts only.
-- No customer, address, token, payment, or secret values are selected.

select current_database() as database_name, current_user as connected_role,
       current_setting('server_version') as postgres_version;

select n.nspname as schema_name, c.relname as relation_name, c.relkind,
       c.reltuples::bigint as approximate_rows
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in (
 'rental_package_mutation_receipts','booking_bundle_selections',
 'rental_bundles','rental_bundle_groups','rental_bundle_group_items',
 'rental_bundle_addons','rental_setup_service_settings',
 'rental_delivery_rules','mobile_device_registrations',
 'inbound_message_push_outbox','customer_messages')
order by relation_name;

select table_name,column_name,data_type,is_nullable,column_default
from information_schema.columns
where table_schema='public' and table_name in (
 'rental_bundles','rental_delivery_rules','rental_setup_service_settings',
 'mobile_device_registrations','inbound_message_push_outbox')
order by table_name,ordinal_position;

select n.nspname as schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) as identity_arguments,
       p.prosecdef as security_definer, p.proconfig as configuration,
       pg_get_userbyid(p.proowner) as owner_role
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and (
 (p.proname='mutate_rental_package_lifecycle') or
 (p.proname='save_rental_setup_service_settings') or
 (p.proname='accept_mixed_checkout_quote') or
 (p.proname='register_mobile_device') or
 (p.proname in ('enqueue_inbound_message_push_intents',
                'reconcile_recent_inbound_message_push_intents',
                'claim_inbound_message_push_outbox',
                'begin_inbound_message_push_submission',
                'complete_inbound_message_push_submission',
                'quarantine_expired_inbound_message_push_submissions')))
order by p.proname,identity_arguments;

select tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies
where schemaname='public' and tablename in (
 'rental_package_mutation_receipts','rental_bundles',
 'rental_setup_service_settings','rental_delivery_rules',
 'mobile_device_registrations','inbound_message_push_outbox')
order by tablename,policyname;

select table_name,constraint_name,constraint_type
from information_schema.table_constraints
where table_schema='public' and table_name in (
 'rental_package_mutation_receipts','booking_bundle_selections',
 'rental_bundles','rental_setup_service_settings',
 'rental_delivery_rules','mobile_device_registrations',
 'inbound_message_push_outbox')
order by table_name,constraint_name;

select schemaname,tablename,indexname,indexdef
from pg_indexes
where schemaname='public' and tablename in (
 'rental_package_mutation_receipts','booking_bundle_selections',
 'rental_bundles','rental_setup_service_settings',
 'rental_delivery_rules','mobile_device_registrations',
 'inbound_message_push_outbox')
order by tablename,indexname;

select routine_name, specific_name, privilege_type, grantee
from information_schema.routine_privileges
where specific_schema='public' and routine_name in (
 'mutate_rental_package_lifecycle','save_rental_setup_service_settings',
 'accept_mixed_checkout_quote','register_mobile_device',
 'enqueue_inbound_message_push_intents',
 'reconcile_recent_inbound_message_push_intents',
 'claim_inbound_message_push_outbox',
 'begin_inbound_message_push_submission',
 'complete_inbound_message_push_submission',
 'quarantine_expired_inbound_message_push_submissions')
order by routine_name,grantee,privilege_type;

select count(*) filter (where status='published') as published_packages,
       count(*) filter (where status='draft') as draft_packages,
       count(*) filter (where status='archived') as archived_packages,
       count(*) as total_packages
from public.rental_bundles;

select business_id, count(*) as active_delivery_rules,
       exists(select 1 from information_schema.columns
              where table_schema='public' and table_name='rental_delivery_rules'
                and column_name='city_overrides') as city_column_present
from public.rental_delivery_rules
group by business_id;

select count(*) as total_mobile_registrations,
       count(*) filter (where is_active) as active_mobile_registrations,
       count(*) filter (where installation_id is not null) as installation_aware_registrations
from public.mobile_device_registrations;
