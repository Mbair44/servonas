begin;

-- Historical bookings predate return tracking. Only an explicit custody hold
-- should extend a reservation beyond its scheduled end.
create or replace function public.assert_rental_resource_available_except(
 p_business uuid,p_resource uuid,p_quantity bigint,p_start timestamptz,p_end timestamptz,p_buffer integer,p_exclude_booking uuid
) returns void language plpgsql set search_path=pg_catalog,public as $$
declare stock bigint; active boolean; reserved bigint; zone text;
begin
 if p_quantity<1 or p_start is null or p_end is null or p_end<=p_start then
  raise exception 'Invalid resource reservation.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_resource::text,0));
 select i.stock_quantity,i.active into stock,active from public.inventory_items i
 where i.id=p_resource and i.business_id=p_business;
 if not found or not active then raise exception 'Resource is unavailable.'; end if;
 select coalesce(timezone,'America/Phoenix') into zone from public.booking_settings where business_id=p_business;
 zone:=coalesce(zone,'America/Phoenix');
 if exists(select 1 from public.blocked_dates where inventory_item_id=p_resource
  and blocked_date between (p_start at time zone zone)::date and (p_end at time zone zone)::date)
 then raise exception 'Resource is blocked for this rental period.'; end if;
 select coalesce(sum(r.quantity),0) into reserved from public.booking_inventory_reservations r
 join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
 where r.business_id=p_business and r.resource_inventory_item_id=p_resource
  and (p_exclude_booking is null or r.booking_id<>p_exclude_booking)
  and (
   (b.status in ('pending_payment','paid','confirmed')
    and r.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
    and r.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start)
   or (r.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
    and not exists(select 1 from public.rental_return_receipts t where t.booking_id=b.id and t.outcome='returned')
    and exists(select 1 from public.rental_return_holds h where h.booking_id=b.id and h.business_id=b.business_id))
  );
 if exists(select 1 from public.booking_amendment_inventory_holds h
  join public.booking_amendments a on a.id=h.amendment_id and a.business_id=h.business_id
  where h.business_id=p_business and h.resource_inventory_item_id=p_resource
   and (p_exclude_booking is null or a.booking_id<>p_exclude_booking)
   and a.status in ('pending_payment','payment_processing') and a.expires_at>clock_timestamp()
   and h.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
   and h.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start)
 then raise exception 'Resource is held for an active amendment.'; end if;
 if reserved+p_quantity>stock then raise exception 'Resource is already reserved for this rental period.'; end if;
end $$;

-- Return the same reservation windows used by the capacity check. An explicit
-- hold extends through the requested window until a return is recorded.
create function public.public_rental_availability_windows(
 p_business uuid,p_resources uuid[],p_start timestamptz,p_end timestamptz
) returns table(resource_inventory_item_id uuid,quantity integer,rental_starts_at timestamptz,rental_ends_at timestamptz)
language sql stable set search_path=pg_catalog,public as $$
 select r.resource_inventory_item_id,r.quantity,r.rental_starts_at,
  case when h.booking_id is not null and t.booking_id is null
   then greatest(r.rental_ends_at,p_end) else r.rental_ends_at end
 from public.booking_inventory_reservations r
 join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
 left join public.rental_return_holds h on h.booking_id=b.id and h.business_id=b.business_id
 left join public.rental_return_receipts t on t.booking_id=b.id and t.business_id=b.business_id and t.outcome='returned'
 where r.business_id=p_business and r.resource_inventory_item_id=any(p_resources)
  and r.rental_starts_at<p_end
  and ((b.status in ('pending_payment','paid','confirmed') and r.rental_ends_at>p_start)
   or (h.booking_id is not null and t.booking_id is null));
$$;
revoke all on function public.public_rental_availability_windows(uuid,uuid[],timestamptz,timestamptz)
 from public,anon,authenticated;
grant execute on function public.public_rental_availability_windows(uuid,uuid[],timestamptz,timestamptz) to service_role;

-- Banners follow the same custody policy.
create or replace function public.themed_banner_available_quantity(p_banner_id uuid,p_starts_at timestamptz,p_ends_at timestamptz)
returns integer language sql stable security definer set search_path=public as $$
 select greatest(0,b.physical_quantity-coalesce((
  select sum(r.quantity)::integer from public.booking_themed_banner_reservations r
  join public.bookings booking on booking.id=r.booking_id and booking.business_id=r.business_id
  where r.banner_id=b.id and r.business_id=b.business_id and (
   (booking.status in ('pending_payment','paid','confirmed')
    and r.rental_starts_at<p_ends_at+make_interval(mins=>coalesce((select buffer_minutes from public.booking_settings where business_id=b.business_id),60))
    and r.rental_ends_at+make_interval(mins=>coalesce((select buffer_minutes from public.booking_settings where business_id=b.business_id),60))>p_starts_at)
   or (r.rental_starts_at<p_ends_at and not exists(select 1 from public.rental_return_receipts t where t.booking_id=booking.id and t.outcome='returned')
    and exists(select 1 from public.rental_return_holds h where h.booking_id=booking.id and h.business_id=booking.business_id))
  )),0)) from public.rental_themed_banners b where b.id=p_banner_id;
$$;

create or replace function public.guard_rental_return_banner_capacity() returns trigger
language plpgsql security definer set search_path=public as $$
declare stock integer; reserved bigint; buffer_minutes integer;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.banner_id::text,0));
 select physical_quantity into stock from public.rental_themed_banners
 where id=new.banner_id and business_id=new.business_id;
 if stock is null then raise exception 'Banner unavailable' using errcode='23514'; end if;
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=new.business_id;
 buffer_minutes:=coalesce(buffer_minutes,60);
 select coalesce(sum(r.quantity),0) into reserved
 from public.booking_themed_banner_reservations r join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
 where r.business_id=new.business_id and r.banner_id=new.banner_id and r.id<>new.id and (
  (b.status in ('pending_payment','paid','confirmed')
   and r.rental_starts_at<new.rental_ends_at+make_interval(mins=>buffer_minutes)
   and r.rental_ends_at+make_interval(mins=>buffer_minutes)>new.rental_starts_at)
  or (r.rental_starts_at<new.rental_ends_at and not exists(select 1 from public.rental_return_receipts t where t.booking_id=b.id and t.outcome='returned')
   and exists(select 1 from public.rental_return_holds h where h.booking_id=b.id and h.business_id=b.business_id)));
 if reserved+new.quantity>stock then raise exception 'Banner already reserved' using errcode='23514'; end if;
 return new;
end $$;
commit;
