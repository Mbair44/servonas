-- Extend the Jira 127 fixture with representative rental columns and policies.
alter table public.inventory_items add column daily_price_cents bigint default 0;
alter table public.rental_themed_banners add column id uuid default gen_random_uuid();
alter table public.rental_themed_banners add column physical_quantity integer default 1;
alter table public.job_addon_catalog add column name text;
alter table public.rental_themed_banners enable row level security;
alter table public.job_addon_catalog enable row level security;
create policy banner_read on public.rental_themed_banners for select to authenticated
 using (public.has_business_role(business_id,array['owner','admin','manager','staff']));
create policy catalog_read on public.job_addon_catalog for select to authenticated
 using (public.has_business_role(business_id,array['owner','admin','manager','staff']));
create policy inventory_manage on public.inventory_items for all to authenticated
 using (public.has_business_role(business_id,array['owner','admin','manager']))
 with check (public.has_business_role(business_id,array['owner','admin','manager']));
create policy banner_manage on public.rental_themed_banners for all to authenticated
 using (public.has_business_role(business_id,array['owner','admin','manager']))
 with check (public.has_business_role(business_id,array['owner','admin','manager']));
create policy catalog_manage on public.job_addon_catalog for all to authenticated
 using (public.has_business_role(business_id,array['owner','admin','manager']))
 with check (public.has_business_role(business_id,array['owner','admin','manager']));
grant select,insert,update,delete on public.rental_themed_banners,public.job_addon_catalog to authenticated,anon,service_role;
