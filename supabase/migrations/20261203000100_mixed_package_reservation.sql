begin;

-- A booking request is claimed in the same transaction as its inventory and
-- snapshot. This receipt does not authorize a Stripe attempt or amount.
create table public.mixed_package_reservation_requests (
 business_id uuid not null references public.businesses(id) on delete cascade,
 request_id uuid not null,
 request_fingerprint bytea not null,
 booking_id uuid not null references public.bookings(id) on delete restrict,
 booking_number bigint not null,
 primary key(business_id,request_id)
);
alter table public.mixed_package_reservation_requests enable row level security;
revoke all on public.mixed_package_reservation_requests from public,anon,authenticated;

-- Internal reservation boundary. Public checkout must supply a server-priced
-- intent and handle payment recovery before it can call this function.
create function public.reserve_mixed_package_booking(
 p_business uuid,p_request uuid,p_window jsonb,p_direct jsonb,p_packages jsonb
) returns table(booking_id uuid,booking_number bigint)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 existing public.mixed_package_reservation_requests%rowtype;
 pkg public.rental_bundles%rowtype;
 fingerprint bytea:=sha256(convert_to(jsonb_build_array(p_window,p_direct,p_packages)::text,'UTF8'));
 selection jsonb; components jsonb; package_lines jsonb:='[]'; demand jsonb; direct_snapshot jsonb;
 rental_day date; end_day date; start_time time; end_time time;
 quantity int; price bigint; rental_subtotal bigint:=0;
 created record;
begin
 if p_business is null or p_request is null or jsonb_typeof(p_window) is distinct from 'object'
  or jsonb_typeof(p_direct) is distinct from 'array' or jsonb_typeof(p_packages) is distinct from 'array'
  or jsonb_array_length(p_packages) not between 1 and 50
  or jsonb_array_length(p_direct)+jsonb_array_length(p_packages)>50 then
  raise exception 'Invalid mixed rental selections.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||':mixed:'||p_request::text,0));
 select * into existing from public.mixed_package_reservation_requests r where r.business_id=p_business and r.request_id=p_request;
 if found then
  if existing.request_fingerprint<>fingerprint then raise exception 'This cart request was already used for a different booking.' using errcode='40001'; end if;
  return query select existing.booking_id,existing.booking_number;
  return;
 end if;

 rental_day:=(p_window->>'rentalDate')::date; end_day:=(p_window->>'rentalEndDate')::date;
 start_time:=(p_window->>'startTime')::time; end_time:=(p_window->>'endTime')::time;
 if rental_day is null or end_day is null or start_time is null or end_time is null
  or end_day-rental_day not between 0 and 31 or (rental_day=end_day and end_time<=start_time) then
  raise exception 'Choose a valid rental period.' using errcode='22023';
 end if;
 if (select count(distinct (x->>'id')::uuid) from jsonb_array_elements(p_packages) x)<>jsonb_array_length(p_packages)
  or (select count(distinct (x->>'inventoryItemId')::uuid) from jsonb_array_elements(p_direct) x)<>jsonb_array_length(p_direct)
  or exists(select 1 from jsonb_array_elements(p_direct) x where not coalesce((x->>'quantity')::int between 1 and 10000,false)
   or not coalesce((x->>'unitPriceCents')::int>=0,false)) then
  raise exception 'Invalid mixed rental quantities.' using errcode='22023';
 end if;

 for selection in select value from jsonb_array_elements(p_packages) order by (value->>'id')::uuid loop
  quantity:=(selection->>'quantity')::int;
  select * into pkg from public.rental_bundles b where b.business_id=p_business and b.id=(selection->>'id')::uuid for share;
  if not found or pkg.status<>'published' or not pkg.customer_visible
    or pkg.updated_at is distinct from (selection->>'revision')::timestamptz
    or not coalesce(quantity between 1 and 10000,false) then
   raise exception 'A package changed or is unavailable. Review your cart.' using errcode='40001';
  end if;
  if exists(select 1 from public.rental_bundle_groups g
   left join public.rental_bundle_group_items i on i.group_id=g.id
   where g.bundle_id=pkg.id group by g.id having g.business_id<>p_business or g.selection_mode<>'fixed'
    or count(i.id)=0 or g.min_selections<>count(i.id) or g.max_selections<>count(i.id)
    or bool_or(i.business_id<>p_business or i.quantity not between 1 and 10000))
   or not exists(select 1 from public.rental_bundle_groups g where g.bundle_id=pkg.id)
   or exists(select 1 from public.rental_bundle_addons a where a.bundle_id=pkg.id and a.is_required
    and (a.business_id<>p_business or a.quantity not between 1 and 10000)) then
   raise exception 'A package requires unsupported selections.' using errcode='22023';
  end if;
  with included as (
   select i.inventory_item_id,i.quantity,i.upgrade_price_cents adjustment
    from public.rental_bundle_groups g join public.rental_bundle_group_items i on i.group_id=g.id where g.bundle_id=pkg.id
   union all
   select a.inventory_item_id,a.quantity,a.price_adjustment_cents from public.rental_bundle_addons a where a.bundle_id=pkg.id and a.is_required
  ), quantities as (
   select c.inventory_item_id,sum(c.quantity) qty,sum(c.adjustment) extra from included c group by c.inventory_item_id
  )
  select jsonb_agg(jsonb_build_object('inventoryItemId',q.inventory_item_id,'quantity',q.qty,'name',i.name,
   'standardRetailWeightCents',q.qty::bigint*i.daily_price_cents) order by q.inventory_item_id),
   sum(q.extra)+case when extract(dow from rental_day) in (0,5,6) then pkg.weekend_price_cents else pkg.weekday_price_cents end
  into components,price
  from quantities q left join public.inventory_items i on i.id=q.inventory_item_id and i.business_id=p_business and i.active;
  if components is null or exists(select 1 from jsonb_array_elements(components) x where x->>'name' is null)
   or price is distinct from (selection->>'unitPriceCents')::bigint then
   raise exception 'A package price or component changed. Review your cart.' using errcode='40001';
  end if;
  rental_subtotal:=rental_subtotal+quantity::bigint*price;
  package_lines:=package_lines||jsonb_build_array(jsonb_build_object('id',pkg.id,'name',pkg.name,'quantity',quantity,
   'unitPriceCents',price,'components',components));
 end loop;

 select jsonb_agg(jsonb_build_object('inventoryItemId',id,'quantity',qty) order by id) into demand from (
  select id,sum(qty) qty from (
   select (x->>'inventoryItemId')::uuid id,(x->>'quantity')::bigint qty from jsonb_array_elements(p_direct) x
   union all
   select (c->>'inventoryItemId')::uuid,(c->>'quantity')::bigint*(p->>'quantity')::int
   from jsonb_array_elements(package_lines) p cross join lateral jsonb_array_elements(p->'components') c
  ) lines group by id
 ) totals;
 if jsonb_array_length(demand)>50 or exists(
  select 1 from jsonb_array_elements(demand) x left join public.inventory_items i on i.id=(x->>'inventoryItemId')::uuid
   where i.business_id is distinct from p_business or not i.active or (x->>'quantity')::bigint not between 1 and 10000
 ) then raise exception 'Selected equipment is unavailable in this workspace.' using errcode='22023'; end if;

 -- The canonical allocator takes sorted resource locks and writes reservations.
 -- Its existing insert trigger rejects live amendment holds.
 if exists(
  select 1 from jsonb_array_elements(demand) x
  join public.rental_listing_inventory_requirements r on r.listing_inventory_item_id=(x->>'inventoryItemId')::uuid
  left join public.inventory_items i on i.id=r.resource_inventory_item_id
  where i.business_id is distinct from p_business or not i.active
 ) then raise exception 'Shared equipment is unavailable in this workspace.' using errcode='22023'; end if;

 select * into strict created from public.create_public_booking_quantities_timed(demand,rental_day,end_day,
  p_window->>'firstName',p_window->>'lastName',p_window->>'email',p_window->>'phone',start_time,end_time,
  p_window->>'address',p_window->>'city',p_window->>'zipCode',coalesce(p_window->>'notes',''));
 rental_subtotal:=rental_subtotal+coalesce((select sum((x->>'quantity')::bigint*(x->>'unitPriceCents')::bigint) from jsonb_array_elements(p_direct) x),0);
 select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',i.id,'name',i.name,'quantity',(x->>'quantity')::int,
  'unitPriceCents',(x->>'unitPriceCents')::int) order by i.id),'[]') into direct_snapshot
 from jsonb_array_elements(p_direct) x join public.inventory_items i on i.id=(x->>'inventoryItemId')::uuid and i.business_id=p_business;
 insert into public.booking_bundle_selections(business_id,booking_id,bundle_snapshot,selection_snapshot,weekday_price_cents,rental_subtotal_cents)
 values(p_business,created.booking_id,jsonb_build_object('version',2,'packages',package_lines),
  jsonb_build_object('direct',direct_snapshot,'items',demand),0,rental_subtotal);
 -- A quote/reservation is never itself a payment confirmation.
 update public.bookings set subtotal_cents=rental_subtotal,total_cents=rental_subtotal where id=created.booking_id and business_id=p_business;
 insert into public.mixed_package_reservation_requests values(p_business,p_request,fingerprint,created.booking_id,created.booking_number);
 return query select created.booking_id,created.booking_number;
end;
$$;
revoke all on function public.reserve_mixed_package_booking(uuid,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_mixed_package_booking(uuid,uuid,jsonb,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
