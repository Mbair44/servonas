begin;
-- Both the canonical allocator and accessory reservations use this same
-- resource check, lock key, ledger and existing amendment-hold insert guard.
create function public.assert_rental_resource_available(
 p_business uuid,p_resource uuid,p_quantity bigint,p_start timestamptz,p_end timestamptz,p_buffer integer
) returns void language plpgsql set search_path=pg_catalog,public as $$
declare stock bigint; active boolean; reserved bigint; zone text;
begin
 if p_quantity<1 or p_start is null or p_end is null or p_end<=p_start then
  raise exception 'Invalid resource reservation.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_resource::text,0));
 select stock_quantity,i.active into stock,active from public.inventory_items i where id=p_resource and business_id=p_business;
 if not found or not active then raise exception 'Resource is unavailable.'; end if;
 select coalesce(timezone,'America/Phoenix') into zone from public.booking_settings where business_id=p_business;
 zone:=coalesce(zone,'America/Phoenix');
 if exists(select 1 from public.blocked_dates where inventory_item_id=p_resource
  and blocked_date between (p_start at time zone zone)::date and (p_end at time zone zone)::date)
 then raise exception 'Resource is blocked for this rental period.'; end if;
 select coalesce(sum(r.quantity),0) into reserved from public.booking_inventory_reservations r
 join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
 where r.business_id=p_business and r.resource_inventory_item_id=p_resource and b.status in ('pending_payment','paid','confirmed')
  and r.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
  and r.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start;
 if exists(select 1 from public.booking_amendment_inventory_holds h
  join public.booking_amendments a on a.id=h.amendment_id and a.business_id=p_business
  where h.business_id=p_business and h.resource_inventory_item_id=p_resource
   and a.status in ('pending_payment','payment_processing') and a.expires_at>clock_timestamp()
   and h.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
   and h.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start)
 then raise exception 'Resource is held for an active amendment.'; end if;
 if reserved+p_quantity>stock then raise exception 'Resource is already reserved for this rental period.'; end if;
end $$;
do $$
declare definition text; first_pos integer; last_pos integer; tail text;
begin
 definition:=pg_get_functiondef('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'::regprocedure);
 first_pos:=strpos(definition,'perform pg_advisory_xact_lock(hashtextextended(v_resource.id::text,0))');
 if first_pos=0 then raise exception 'Unexpected canonical resource allocator'; end if;
 tail:=substr(definition,first_pos);
 last_pos:=strpos(tail,'end loop;');
 if last_pos=0 or strpos(substr(tail,1,last_pos),'v_reserved+v_resource.requested_quantity')=0 then
  raise exception 'Unexpected canonical resource capacity check'; end if;
 definition:=substr(definition,1,first_pos-1)||
  'perform public.assert_rental_resource_available(v_business_id,v_resource.id,v_resource.requested_quantity,v_start,v_end,v_buffer); '||
  substr(tail,last_pos);
 execute definition;
end $$;
create or replace function public.reserve_customer_generator_inventory() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.bookings%rowtype; listing uuid; r record; buffer_minutes integer;
begin
 if new.origin is distinct from 'customer_checkout' or not exists(select 1 from public.job_addon_catalog
  where id=new.catalog_id and business_id=new.business_id and is_power_generator)
 then return new; end if;
 select inventory_item_id into listing from public.rental_generator_profiles
  where business_id=new.business_id and catalog_id=new.catalog_id;
 if listing is null or not exists(select 1 from public.inventory_items where id=listing and business_id=new.business_id and active)
 then raise exception 'Generator inventory is not configured.'; end if;
 select * into strict b from public.bookings where id=new.booking_id and business_id=new.business_id for update;
 if b.status not in ('pending_payment','paid','confirmed') then raise exception 'Booking is unavailable.'; end if;
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=new.business_id;
 if not exists(select 1 from public.rental_listing_inventory_requirements where business_id=new.business_id and listing_inventory_item_id=listing)
 then raise exception 'Generator physical inventory is not configured.'; end if;
 for r in select q.resource_inventory_item_id,q.quantity_required from public.rental_listing_inventory_requirements q
  where q.business_id=new.business_id and q.listing_inventory_item_id=listing order by q.resource_inventory_item_id loop
  perform public.assert_rental_resource_available(new.business_id,r.resource_inventory_item_id,
   r.quantity_required::bigint*new.quantity,b.rental_starts_at,b.rental_ends_at,buffer_minutes);
  insert into public.booking_inventory_reservations(business_id,booking_id,job_addon_id,listing_inventory_item_id,
   resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  values(new.business_id,b.id,new.id,listing,r.resource_inventory_item_id,r.quantity_required*new.quantity,1,
   b.rental_starts_at,b.rental_ends_at);
 end loop;
 return new;
end $$;
-- Keep the same authoritative ledger current when an authorized booking
-- amendment changes a customer generator add-on's quantity or catalog item.
create function public.refresh_customer_generator_inventory() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.bookings%rowtype; listing uuid; r record; buffer_minutes integer; is_generator boolean;
begin
 if new.booking_id is distinct from old.booking_id or new.business_id is distinct from old.business_id then
  raise exception 'Generator add-ons cannot be moved between bookings.' using errcode='22023';
 end if;
 select * into strict b from public.bookings where id=new.booking_id and business_id=new.business_id for update;
 select exists(select 1 from public.job_addon_catalog c where c.id=new.catalog_id
   and c.business_id=new.business_id and c.is_power_generator)
 into is_generator;
 for r in
  select resources.resource_inventory_item_id from (
   select x.resource_inventory_item_id from public.booking_inventory_reservations x
    where x.business_id=old.business_id and x.job_addon_id=old.id
   union
   select q.resource_inventory_item_id from public.rental_generator_profiles p
    join public.rental_listing_inventory_requirements q on q.business_id=p.business_id
      and q.listing_inventory_item_id=p.inventory_item_id
    where is_generator and p.business_id=new.business_id and p.catalog_id=new.catalog_id
  ) resources order by resources.resource_inventory_item_id
 loop
  perform pg_advisory_xact_lock(hashtextextended(r.resource_inventory_item_id::text,0));
 end loop;
 delete from public.booking_inventory_reservations where business_id=old.business_id and job_addon_id=old.id;
 if new.origin is distinct from 'customer_checkout' or not is_generator then return new; end if;
 select inventory_item_id into listing from public.rental_generator_profiles
  where business_id=new.business_id and catalog_id=new.catalog_id;
 if listing is null or not exists(select 1 from public.inventory_items where id=listing and business_id=new.business_id and active)
 then raise exception 'Generator inventory is not configured.'; end if;
 if b.status not in ('pending_payment','paid','confirmed') or b.rental_starts_at is null or b.rental_ends_at is null
 then raise exception 'Generator booking window is unavailable.'; end if;
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=new.business_id;
 buffer_minutes:=coalesce(buffer_minutes,60);
 if not exists(select 1 from public.rental_listing_inventory_requirements
  where business_id=new.business_id and listing_inventory_item_id=listing)
 then raise exception 'Generator physical inventory is not configured.'; end if;
 for r in select q.resource_inventory_item_id,q.quantity_required
  from public.rental_listing_inventory_requirements q
  where q.business_id=new.business_id and q.listing_inventory_item_id=listing
  order by q.resource_inventory_item_id
 loop
  perform public.assert_rental_resource_available(new.business_id,r.resource_inventory_item_id,
   r.quantity_required::bigint*new.quantity,b.rental_starts_at,b.rental_ends_at,buffer_minutes);
  insert into public.booking_inventory_reservations(business_id,booking_id,job_addon_id,listing_inventory_item_id,
   resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  values(new.business_id,b.id,new.id,listing,r.resource_inventory_item_id,r.quantity_required*new.quantity,1,
   b.rental_starts_at,b.rental_ends_at);
 end loop;
 return new;
end $$;
create trigger refresh_customer_generator_inventory after update of quantity,catalog_id,origin
 on public.job_addons for each row execute function public.refresh_customer_generator_inventory();
revoke all on function public.assert_rental_resource_available(uuid,uuid,bigint,timestamptz,timestamptz,integer)
 ,public.refresh_customer_generator_inventory() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
