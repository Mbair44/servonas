begin;

create table public.seasonal_furniture_offers (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 code text not null check(code ~ '^[a-z0-9-]{2,80}$'),
 active boolean not null default false,
 delivery_date date not null,
 pickup_date date not null,
 pricing_date date not null,
 booking_closes_on date not null,
 included_days integer not null check(included_days between 1 and 31),
 created_at timestamptz not null default now(),
 unique(business_id,code),
 check(pickup_date>=delivery_date and pickup_date-delivery_date between 0 and 30),
 check(included_days=pickup_date-delivery_date+1),
 check(pricing_date between delivery_date and pickup_date),
 check(booking_closes_on<=delivery_date)
);
alter table public.seasonal_furniture_offers enable row level security;
revoke all on public.seasonal_furniture_offers from public,anon;
grant select,insert,update,delete on public.seasonal_furniture_offers to authenticated;
grant select,insert,update,delete on public.seasonal_furniture_offers to service_role;
create policy "seasonal offers readable by members" on public.seasonal_furniture_offers
 for select to authenticated using(public.is_business_member(business_id));
create policy "seasonal offers managed by owners" on public.seasonal_furniture_offers
 for all to authenticated using(public.has_business_role(business_id,array['owner','admin']))
 with check(public.has_business_role(business_id,array['owner','admin']));

-- The initial tenant is configured as data; checkout and pricing code use only
-- the tenant-scoped offer row. No package identifier or price is seeded.
insert into public.seasonal_furniture_offers
 (business_id,code,active,delivery_date,pickup_date,pricing_date,booking_closes_on,included_days)
select business_id,'christmas',true,date '2026-12-23',date '2026-12-26',
 date '2026-12-25',date '2026-12-22',4
from public.booking_settings where public_slug='copper-state-bounce'
on conflict(business_id,code) do nothing;

create function public.seasonal_furniture_package_price(
 p_business uuid,p_bundle uuid,p_code text,p_start date,p_end date,p_adjustment bigint
) returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 offer public.seasonal_furniture_offers%rowtype;
 bundle public.rental_bundles%rowtype;
 settings public.booking_settings%rowtype;
 base_price bigint;extra_days integer;additional_price bigint;
begin
 select * into offer from public.seasonal_furniture_offers
  where business_id=p_business and code=p_code and active for share;
 select * into settings from public.booking_settings where business_id=p_business;
 if not found or offer.id is null or (current_timestamp at time zone coalesce(settings.timezone,'America/Phoenix'))::date>offer.booking_closes_on
   or p_start<>offer.delivery_date or p_end<offer.pickup_date or p_end-p_start not between 0 and 30 then
  raise exception 'Seasonal offer or rental window is unavailable.' using errcode='22023';
 end if;
 select * into bundle from public.rental_bundles where id=p_bundle and business_id=p_business
  and status='published' and customer_visible for share;
 if not found then raise exception 'Seasonal package is unavailable.' using errcode='22023'; end if;
 if exists(
  select 1 from (
   select i.inventory_item_id from public.rental_bundle_groups g
    join public.rental_bundle_group_items i on i.group_id=g.id where g.bundle_id=p_bundle
   union all
   select a.inventory_item_id from public.rental_bundle_addons a where a.bundle_id=p_bundle and a.is_required
  ) required left join public.inventory_items item on item.id=required.inventory_item_id and item.business_id=p_business
  where item.id is null or not item.active or coalesce(lower(trim(item.category)),'') not in ('furniture','tables & chairs','tables and chairs','tables','chairs')
 ) then raise exception 'Seasonal package contains ineligible equipment.' using errcode='22023'; end if;
 base_price:=(case when extract(dow from offer.pricing_date) in (0,5,6)
  then bundle.weekend_price_cents else bundle.weekday_price_cents end)+p_adjustment;
 extra_days:=p_end-offer.pickup_date;
 if extra_days>0 and not coalesce(settings.allow_multi_day_rentals,false) then
  raise exception 'Additional rental days are unavailable.' using errcode='22023';
 end if;
 additional_price:=case settings.additional_day_pricing_type
  when 'percentage_discount' then round(base_price::numeric*(100-coalesce(settings.additional_day_discount_percent,0))/100)::bigint
  when 'flat_rate' then coalesce(settings.additional_day_flat_rate_cents,base_price)
  else base_price end;
 if base_price<0 or additional_price<0 then raise exception 'Seasonal package price is invalid.' using errcode='22023'; end if;
 return base_price+extra_days*additional_price;
end;
$$;
revoke all on function public.seasonal_furniture_package_price(uuid,uuid,text,date,date,bigint) from public,anon,authenticated;
grant execute on function public.seasonal_furniture_package_price(uuid,uuid,text,date,date,bigint) to service_role;

create function public.is_seasonal_furniture_rental_line(
 items jsonb,tenant uuid,item_id uuid,category text,delivery date,pickup date
) returns boolean language sql stable set search_path=pg_catalog,public as $$
 select lower(trim(category)) in ('furniture','tables & chairs','tables and chairs','tables','chairs')
  and items @> jsonb_build_array(jsonb_build_object('inventoryItemId',item_id,'rentalOffer','christmas'))
  and exists(select 1 from public.seasonal_furniture_offers offer
   join public.booking_settings settings on settings.business_id=offer.business_id
   where offer.business_id=tenant and offer.code='christmas' and offer.active
    and delivery=offer.delivery_date and pickup>=offer.pickup_date and pickup-delivery between 0 and 30
    and (current_timestamp at time zone coalesce(settings.timezone,'America/Phoenix'))::date<=offer.booking_closes_on);
$$;
revoke all on function public.is_seasonal_furniture_rental_line(jsonb,uuid,uuid,text,date,date) from public,anon,authenticated;

-- Preserve the existing inflatable clause exactly; the new tenant-owned
-- furniture clause is evaluated only for marked furniture component lines.
create or replace function public.is_christmas_rental_line(
 items jsonb,tenant uuid,item_id uuid,item_name text,category text,delivery date,pickup date
) returns boolean language sql stable set search_path=pg_catalog,public as $$
 select (tenant='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
    and (now() at time zone 'America/Phoenix')::date<=date '2026-12-22'
    and delivery=date '2026-12-23' and pickup=date '2026-12-26'
    and concat_ws(' ',item_name,category) ~* '(bounce|slide|combo|obstacle|inflatable)'
    and items @> jsonb_build_array(jsonb_build_object('inventoryItemId',item_id,'rentalOffer','christmas')))
   or public.is_seasonal_furniture_rental_line(items,tenant,item_id,category,delivery,pickup);
$$;

-- Extend the existing transactional reservation boundary. Its sorted resource
-- locks, component expansion, occupancy window and release behavior remain in place.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('public.reserve_mixed_package_booking(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure);
 if strpos(definition,'if components is null or exists')=0 then
  raise exception 'Unexpected mixed package reservation definition; review migration before applying.';
 end if;
 if strpos(definition,'select * into strict created from public.allocate_timed_rental_booking')=0 then
  raise exception 'Unexpected mixed booking allocator call; review migration before applying.';
 end if;
 definition:=replace(definition,'if components is null or exists',
  'if p_window->>''seasonalOffer'' is not null then
     if jsonb_array_length(p_direct)>0 then raise exception ''Seasonal mixed carts are unavailable.'' using errcode=''22023''; end if;
     price:=public.seasonal_furniture_package_price(p_business,pkg.id,p_window->>''seasonalOffer'',rental_day,end_day,
      price-(case when extract(dow from rental_day) in (0,5,6) then pkg.weekend_price_cents else pkg.weekday_price_cents end));
   end if;
   if components is null or exists');
 definition:=replace(definition,'select * into strict created from public.allocate_timed_rental_booking',
  'if p_window->>''seasonalOffer'' is not null then
     select jsonb_agg(x || jsonb_build_object(''rentalOffer'',''christmas'')) into demand
      from jsonb_array_elements(demand) x;
   end if;
   select * into strict created from public.allocate_timed_rental_booking');
 execute definition;
end;
$$;

do $$
declare definition text;
begin
 definition:=pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
 if strpos(definition,'select * into strict reserved from public.reserve_mixed_package_booking')=0 then
  raise exception 'Unexpected mixed quote acceptance definition; review migration before applying.';
 end if;
 definition:=replace(definition,'select * into strict reserved from public.reserve_mixed_package_booking',
  'if coalesce(p_quote#>>''{seasonalOffer,code}'','''')<>coalesce(p_window->>''seasonalOffer'','''') then
     raise exception ''Seasonal offer context does not match the accepted quote.'' using errcode=''22023'';
   end if;
   select * into strict reserved from public.reserve_mixed_package_booking');
 definition:=replace(definition,
  'update public.bookings set subtotal_cents=subtotal,tax_cents=tax',
  'if p_window->>''seasonalOffer'' is not null then
     update public.booking_bundle_selections
      set bundle_snapshot=bundle_snapshot || jsonb_build_object(''seasonalOffer'',p_quote->''seasonalOffer'')
      where business_id=p_business and booking_id=reserved.booking_id;
   end if;
   update public.bookings set subtotal_cents=subtotal,tax_cents=tax');
 execute definition;
end;
$$;

notify pgrst,'reload schema';
commit;
