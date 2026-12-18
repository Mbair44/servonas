-- Servonas Phase 1 release preflight. Run as an authorized production
-- database operator in the Supabase SQL Editor. Read-only transaction.
-- Review each result set. Do not paste definitions into public channels.
begin read only;
select current_database() as database_name, current_user as operator,
       pg_is_in_recovery() as in_recovery, now() as checked_at;

-- Required relations and current RLS state. A missing prerequisite is a stop.
with required(name) as (values
 ('auth.users'),('public.businesses'),('public.business_members'),
 ('public.business_entitlements'),('public.website_builder_drafts'),
 ('public.business_website_onboarding_states'),('public.business_website_settings'),
 ('public.inventory_items'),('public.bookings'),
 ('public.booking_inventory_reservations'),('public.booking_amendments'),
 ('public.booking_amendment_inventory_holds'),('public.rental_return_holds'),
 ('public.rental_return_receipts'),('public.rental_themed_banners'),
 ('public.booking_themed_banner_reservations')
)
select r.name, c.oid is not null as present, c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced
from required r left join pg_class c on c.oid=to_regclass(r.name)
order by r.name;

-- Phase 1 column prerequisites and key availability columns.
with required(relation_name,column_name) as (values
 ('auth.users','email'),('auth.users','email_confirmed_at'),
 ('public.businesses','owner_user_id'),('public.businesses','is_deleted'),
 ('public.business_members','user_id'),('public.business_members','business_id'),
 ('public.business_members','role'),('public.website_builder_drafts','token_hash'),
 ('public.website_builder_drafts','expires_at'),
 ('public.website_builder_drafts','claimed_by_user_id'),
 ('public.website_builder_drafts','metadata'),
 ('public.business_website_onboarding_states','business_id'),
 ('public.business_website_settings','custom_domain'),
 ('public.business_website_settings','domain_status'),
 ('public.booking_inventory_reservations','resource_inventory_item_id'),
 ('public.rental_return_holds','booking_id'),
 ('public.rental_return_receipts','outcome')
)
select r.relation_name,r.column_name,a.attnum is not null as present,
       format_type(a.atttypid,a.atttypmod) as data_type
from required r left join pg_attribute a
 on a.attrelid=to_regclass(r.relation_name) and a.attname=r.column_name
 and a.attnum>0 and not a.attisdropped
order by 1,2;

-- Effective definitions, overloads, SECURITY DEFINER, search path and ACLs.
-- Missing functions have no rows; compare to the expected names below.
with expected(name) as (values
 ('create_anonymous_website_first_workspace'),('claim_website_builder_draft'),
 ('provision_website_builder_draft'),('guard_website_domain_verification'),
 ('public_rental_availability_windows'),('assert_rental_resource_available_except'),
 ('themed_banner_available_quantity'),('guard_rental_return_banner_capacity')
)
select e.name,p.oid::regprocedure as signature,p.prosecdef as security_definer,
       p.proconfig as settings,p.proacl as acl,
       case when p.oid is not null then has_function_privilege('anon',p.oid,'execute') end as anon_execute,
       case when p.oid is not null then has_function_privilege('authenticated',p.oid,'execute') end as authenticated_execute,
       case when p.oid is not null then has_function_privilege('service_role',p.oid,'execute') end as service_execute,
       case when p.oid is not null then pg_get_functiondef(p.oid) end as definition
from expected e left join pg_namespace n on n.nspname='public'
left join pg_proc p on p.pronamespace=n.oid and p.proname=e.name and p.prokind='f'
order by e.name,p.oid;

-- Explicit or default PUBLIC execute grants on all sensitive overloads.
select p.oid::regprocedure as signature,a.privilege_type
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
where n.nspname='public' and a.grantee=0 and a.privilege_type='EXECUTE'
 and p.proname in ('create_anonymous_website_first_workspace',
 'claim_website_builder_draft','provision_website_builder_draft',
 'public_rental_availability_windows')
order by 1;

-- Trigger presence and enabled status on relevant tables.
select t.tgrelid::regclass as relation,t.tgname,t.tgenabled,
       pg_get_triggerdef(t.oid) as definition
from pg_trigger t where not t.tgisinternal
 and t.tgrelid in (to_regclass('public.business_website_settings'),
                   to_regclass('public.bookings'),
                   to_regclass('public.booking_inventory_reservations'),
                   to_regclass('public.booking_themed_banner_reservations'))
order by 1,2;

-- Rollout table existence and migration ledger are informational.
-- Manual SQL Editor migrations may not appear in the ledger.
select to_regclass('public.secure_foundation_rollout_control') as rollout_table,
       to_regclass('supabase_migrations.schema_migrations') as migration_ledger;
select case when to_regclass('supabase_migrations.schema_migrations') is not null
 then query_to_xml($q$select version from supabase_migrations.schema_migrations
 where version in ('20261218000100','20261218000200','20261218161629')
 order by version$q$,true,false,'')::text end as recorded_versions;
-- If rollout_table exists, inspect its state in a separate read-only query:
-- select id,paused from public.secure_foundation_rollout_control;
-- Compare effective definitions against the reviewed SQL files regardless
-- of ledger contents. Stop on partial application or unexpected grants.
rollback;
