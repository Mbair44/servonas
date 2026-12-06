-- Read-only Copper State inventory, package component, grant, RLS and gate inspection.
select jsonb_build_object(
  'inventory',(select coalesce(jsonb_agg(to_jsonb(i) order by i.name,i.id),'[]'::jsonb) from public.inventory_items i where i.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
  'groups',(select coalesce(jsonb_agg(to_jsonb(g) order by g.bundle_id,g.sort_order,g.id),'[]'::jsonb) from public.rental_bundle_groups g where g.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
  'group_items',(select coalesce(jsonb_agg(to_jsonb(gi) order by gi.group_id,gi.sort_order,gi.id),'[]'::jsonb) from public.rental_bundle_group_items gi where gi.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
  'addons',(select coalesce(jsonb_agg(to_jsonb(a) order by a.bundle_id,a.sort_order,a.id),'[]'::jsonb) from public.rental_bundle_addons a where a.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
  'tables',(select jsonb_agg(jsonb_build_object('table',c.relname,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity) order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('inventory_items','rental_bundles','rental_bundle_groups','rental_bundle_group_items','rental_bundle_addons','rental_delivery_rules','rental_setup_service_settings')),
  'privileges',jsonb_build_object(
    'lifecycle_exists',to_regprocedure('public.mutate_rental_package_lifecycle(uuid,uuid,uuid,text,uuid,timestamptz)') is not null,
    'setup_exists',to_regprocedure('public.save_rental_setup_service_settings(uuid,boolean,text,text,jsonb,jsonb,uuid)') is not null,
    'inventory_service_role',has_table_privilege('service_role','public.inventory_items','select'),
    'bundles_service_role',has_table_privilege('service_role','public.rental_bundles','select'))
) as phase5_copper_state;
