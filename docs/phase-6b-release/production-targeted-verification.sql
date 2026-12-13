-- Read-only checks for the two tracked migrations and unresolved dependencies.
-- Run in production SQL Editor; do not substitute mutation statements.
select p.oid::regprocedure as function_signature, pg_get_functiondef(p.oid) like '%safe_rental_reschedule%' as mentions_reschedule_safeguard
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname ilike '%reschedule%';
select p.oid::regprocedure as function_signature, pg_get_functiondef(p.oid) like '%tax%' as contains_tax_logic
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and (p.proname ilike '%assisted%' or p.proname ilike '%rental%')
  and pg_get_functiondef(p.oid) ilike '%tax%';
select table_schema,table_name,column_name,data_type from information_schema.columns
where table_schema='public' and table_name in ('bookings','booking_items','booking_bundle_selections','booking_bundle_item_allocations')
order by table_name,ordinal_position;
select p.oid::regprocedure as function_signature, r.rolname as grantee, x.privilege_type
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
join information_schema.routine_privileges x on x.routine_schema=n.nspname and x.routine_name=p.proname
join pg_roles r on r.rolname=x.grantee
where n.nspname='public' and (p.proname ilike '%reschedule%' or p.proname ilike '%tax%' or p.proname ilike '%assisted%')
order by function_signature,grantee;
select schemaname,tablename,indexname from pg_indexes where schemaname='public' and (tablename ilike '%booking%' or tablename ilike '%rental%') order by tablename,indexname;

-- Definitive checks for 20261203000200 and 20261203000600.
with f as (
  select p.oid::regprocedure::text as signature, pg_get_functiondef(p.oid) as body
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
), checks as (
  select '20261203000200.reschedule_function' as check_name,
    exists(select 1 from f where signature='reschedule_linked_booking_operations()' and body like '%rental_rescheduled_keep_existing_pricing%' and body like '%balance_charge_scheduled_for%' and body like '%smart_upsell_offers%') as satisfied
  union all select '20261203000200.reschedule_trigger', exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace where c.relname='jobs' and not t.tgisinternal and p.proname='reschedule_linked_booking_operations' and pg_get_triggerdef(t.oid) ilike '%before update of starts_at,ends_at%')
  union all select '20261203000600.assisted_v2_tax_body', exists(select 1 from f where signature='create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb)' and body like '%taxSnapshot%' and body like '%The booking quote changed.%' and body like '%selected rental items are unavailable%')
  union all select '20261203000600.assisted_v1_tax_body', exists(select 1 from f where signature='create_assisted_rental_booking(uuid,uuid,jsonb,jsonb)' and body like '%taxable_subtotal_cents%' and body like '%The booking quote changed.%')
) select check_name,satisfied from checks order by check_name;
