create table if not exists public.smart_upsell_eligible_packages(business_id uuid not null references public.businesses(id) on delete cascade,rental_bundle_id uuid not null references public.rental_bundles(id) on delete cascade,display_order integer not null default 0,active boolean not null default true,primary key(business_id,rental_bundle_id));
create table if not exists public.smart_upsell_trigger_categories(business_id uuid not null references public.businesses(id) on delete cascade,category text not null,active boolean not null default true,primary key(business_id,category));
alter table public.smart_upsell_eligible_packages enable row level security;
alter table public.smart_upsell_trigger_categories enable row level security;
create policy "members view package upsell targets" on public.smart_upsell_eligible_packages for select to authenticated using(public.is_business_member(business_id));
create policy "owners manage package upsell targets" on public.smart_upsell_eligible_packages for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
create policy "members view upsell categories" on public.smart_upsell_trigger_categories for select to authenticated using(public.is_business_member(business_id));
create policy "owners manage upsell categories" on public.smart_upsell_trigger_categories for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
