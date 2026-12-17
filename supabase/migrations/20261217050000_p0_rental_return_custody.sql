begin;

-- A hold is an administrative safety record, never evidence of physical return.
create table public.rental_return_holds (
 business_id uuid not null references public.businesses(id),
 booking_id uuid primary key references public.bookings(id),
 created_at timestamptz not null default now()
);
create table public.rental_return_receipts (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 booking_id uuid not null references public.bookings(id),
 job_id uuid not null references public.jobs(id),
 employee_id uuid not null references public.employees(id),
 actor_user_id uuid not null,
 request_id uuid not null,
 outcome text not null check(outcome in ('returned','exception')),
 manifest jsonb not null,
 item_report jsonb,
 resolution_note text,
 confirmed_at timestamptz not null default clock_timestamp(),
 unique(business_id,request_id)
);
create unique index rental_return_one_confirmation on public.rental_return_receipts(booking_id) where outcome='returned';
create index rental_return_receipts_booking on public.rental_return_receipts(business_id,booking_id);
alter table public.rental_return_holds enable row level security;
alter table public.rental_return_receipts enable row level security;
revoke all on public.rental_return_holds,public.rental_return_receipts from public,anon,authenticated;
grant select on public.rental_return_holds,public.rental_return_receipts to service_role;

-- Keep newly closed bookings reserved until physical return is verified.
create function public.track_rental_return_hold() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if old.status is distinct from new.status and
    (new.status='completed' or (new.status in ('cancelled','refunded','expired') and old.rental_starts_at<=now()
       and old.status in ('paid','confirmed'))) and
    (exists(select 1 from public.booking_inventory_reservations where business_id=new.business_id and booking_id=new.id)
     or exists(select 1 from public.booking_themed_banner_reservations where business_id=new.business_id and booking_id=new.id)) then
   insert into public.rental_return_holds(business_id,booking_id) values(new.business_id,new.id) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function public.track_rental_return_hold() from public,anon,authenticated;
create trigger track_rental_return_hold after update of status on public.bookings
for each row execute function public.track_rental_return_hold();

create function public.rental_return_manifest(p_business uuid,p_booking uuid) returns jsonb
language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object('key',key,'name',name,'quantity',quantity) order by key),'[]'::jsonb)
 from (
  select 'inventory:'||r.resource_inventory_item_id::text key,
   coalesce(max(nullif(r.resource_name_snapshot,'')),max(i.name),'Equipment') name,sum(r.quantity)::bigint quantity
  from public.booking_inventory_reservations r join public.inventory_items i
   on i.id=r.resource_inventory_item_id and i.business_id=r.business_id
  where r.business_id=p_business and r.booking_id=p_booking group by r.resource_inventory_item_id
  union all
  select 'banner:'||r.banner_id::text,max(r.name_snapshot),sum(r.quantity)::bigint
  from public.booking_themed_banner_reservations r
  where r.business_id=p_business and r.booking_id=p_booking group by r.banner_id
 ) lines;
$$;
revoke all on function public.rental_return_manifest(uuid,uuid) from public,anon,authenticated;

create function public.rental_return_context(p_business uuid,p_job uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare b public.bookings%rowtype; m jsonb;
begin
 if auth.uid() is null or not public.is_business_member(p_business) or not (public.has_business_role(p_business,array['owner','admin','manager'])
    or public.is_active_assigned_job_technician(p_business,p_job)) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business and job_id=p_job;
 if not found then return null; end if;
 if not exists(select 1 from public.jobs where id=p_job and business_id=p_business and not is_deleted) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 m:=public.rental_return_manifest(p_business,b.id);
 return jsonb_build_object('bookingId',b.id,'manifest',m,'fingerprint',md5(m::text),
  'returned',exists(select 1 from public.rental_return_receipts where business_id=p_business and booking_id=b.id and outcome='returned'),
  'hasException',exists(select 1 from public.rental_return_receipts where business_id=p_business and booking_id=b.id and outcome='exception'));
end $$;
revoke all on function public.rental_return_context(uuid,uuid) from public,anon;
grant execute on function public.rental_return_context(uuid,uuid) to authenticated;

create function public.record_rental_return(p_business uuid,p_job uuid,p_request uuid,
 p_fingerprint text,p_outcome text,p_items jsonb default null,p_resolution_note text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare b public.bookings%rowtype; e uuid; m jsonb; prior public.rental_return_receipts%rowtype;
 line jsonb; report jsonb; total bigint; returned bigint; damaged bigint; missing bigint; has_problem boolean:=false;
begin
 if auth.uid() is null or not public.is_business_member(p_business) or not (public.has_business_role(p_business,array['owner','admin','manager'])
    or public.is_active_assigned_job_technician(p_business,p_job)) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 select id into e from public.employees where business_id=p_business and auth_user_id=auth.uid() and is_active;
 if e is null then raise exception 'Active employee required' using errcode='42501'; end if;
 if not exists(select 1 from public.jobs where id=p_job and business_id=p_business and not is_deleted) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business and job_id=p_job for update;
 if not found or b.status not in ('paid','confirmed','completed') then
  raise exception 'Booking not eligible for return' using errcode='23514'; end if;
 if length(coalesce(p_resolution_note,''))>1000 then raise exception 'Resolution note is too long' using errcode='22023'; end if;
 if p_request is null or p_outcome not in ('returned','exception') or p_outcome is null then
  raise exception 'Invalid return request' using errcode='22023'; end if;
 select * into prior from public.rental_return_receipts where business_id=p_business and request_id=p_request;
 if found then
  if prior.booking_id<>b.id or prior.actor_user_id<>auth.uid() or prior.outcome<>p_outcome
     or prior.item_report is distinct from p_items or prior.resolution_note is distinct from p_resolution_note
     or md5(prior.manifest::text) is distinct from p_fingerprint then
   raise exception 'Request key reused with different data' using errcode='23505'; end if;
  return jsonb_build_object('receiptId',prior.id,'outcome',prior.outcome,'replayed',true);
 end if;
 if exists(select 1 from public.rental_return_receipts where booking_id=b.id and outcome='returned') then
  raise exception 'Return already confirmed' using errcode='23505'; end if;
 m:=public.rental_return_manifest(p_business,b.id);
 if jsonb_array_length(m)=0 or md5(m::text) is distinct from p_fingerprint then
  raise exception 'Equipment manifest changed or unavailable' using errcode='23514'; end if;
 if p_outcome='returned' then
  if p_items is not null then raise exception 'Bulk confirmation takes no item quantities' using errcode='22023'; end if;
  if exists(select 1 from public.rental_return_receipts where booking_id=b.id and outcome='exception') and
    (not public.has_business_role(p_business,array['owner','admin','manager']) or nullif(trim(p_resolution_note),'') is null) then
   raise exception 'Office resolution and note required' using errcode='42501'; end if;
 else
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)<>jsonb_array_length(m) then
   raise exception 'Report every equipment line' using errcode='22023'; end if;
  for line in select * from jsonb_array_elements(m) loop
   if (select count(*) from jsonb_array_elements(p_items) x where x->>'key'=line->>'key')<>1 then
    raise exception 'Invalid equipment keys' using errcode='22023'; end if;
   select x into report from jsonb_array_elements(p_items) x where x->>'key'=line->>'key';
   if jsonb_typeof(report->'returned') is distinct from 'number' or
      jsonb_typeof(report->'damaged') is distinct from 'number' or jsonb_typeof(report->'missing') is distinct from 'number'
      or (report->>'returned') !~ '^[0-9]+$' or (report->>'damaged') !~ '^[0-9]+$' or (report->>'missing') !~ '^[0-9]+$' then
    raise exception 'Invalid quantities' using errcode='22023'; end if;
   total:=(line->>'quantity')::bigint; returned:=(report->>'returned')::bigint;
   damaged:=(report->>'damaged')::bigint; missing:=(report->>'missing')::bigint;
   if returned+damaged+missing<>total then raise exception 'Quantities must match manifest' using errcode='22023'; end if;
   has_problem:=has_problem or damaged>0 or missing>0;
  end loop;
  if not has_problem then raise exception 'No exception reported' using errcode='22023'; end if;
 end if;
 insert into public.rental_return_receipts(business_id,booking_id,job_id,employee_id,actor_user_id,request_id,outcome,manifest,item_report,resolution_note)
 values(p_business,b.id,p_job,e,auth.uid(),p_request,p_outcome,m,p_items,p_resolution_note) returning * into prior;
 return jsonb_build_object('receiptId',prior.id,'outcome',prior.outcome,'replayed',false);
end $$;
revoke all on function public.record_rental_return(uuid,uuid,uuid,text,text,jsonb,text) from public,anon;
grant execute on function public.record_rental_return(uuid,uuid,uuid,text,text,jsonb,text) to authenticated;

-- Prevent reservation edits from invalidating recorded custody evidence.
create function public.guard_rental_return_manifest() returns trigger
language plpgsql security definer set search_path=public as $$
declare bid uuid; tenant uuid;
begin
 if tg_op='DELETE' then bid:=old.booking_id; tenant:=old.business_id;
 else bid:=new.booking_id; tenant:=new.business_id; end if;
 perform 1 from public.bookings where id=bid and business_id=tenant for update;
 if exists(select 1 from public.rental_return_receipts where booking_id=bid and business_id=tenant) then
  raise exception 'Equipment has recorded return evidence' using errcode='23514'; end if;
 if tg_op='UPDATE' and (old.booking_id is distinct from new.booking_id or old.business_id is distinct from new.business_id) then
  raise exception 'Reservation ownership cannot change' using errcode='23514'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function public.guard_rental_return_manifest() from public,anon,authenticated;
create trigger guard_rental_return_inventory before insert or update or delete on public.booking_inventory_reservations
 for each row execute function public.guard_rental_return_manifest();
create trigger guard_rental_return_banners before insert or update or delete on public.booking_themed_banner_reservations
 for each row execute function public.guard_rental_return_manifest();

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
    and ((b.status in ('paid','confirmed') and r.rental_ends_at<=now())
      or exists(select 1 from public.rental_return_holds h where h.booking_id=b.id and h.business_id=b.business_id)))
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
    and ((booking.status in ('paid','confirmed') and r.rental_ends_at<=now())
      or exists(select 1 from public.rental_return_holds h where h.booking_id=booking.id and h.business_id=booking.business_id)))
  )),0)) from public.rental_themed_banners b where b.id=p_banner_id;
$$;
-- Older writers may insert reservations without using the shared allocator.
-- Enforce the same resource lock and capacity check at the ledger boundary.
create function public.guard_rental_return_resource_capacity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare other_quantity bigint; buffer_minutes integer;
begin
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=new.business_id;
 buffer_minutes:=coalesce(buffer_minutes,60);
 select coalesce(sum(r.quantity),0) into other_quantity from public.booking_inventory_reservations r
 where r.business_id=new.business_id and r.booking_id=new.booking_id
  and r.resource_inventory_item_id=new.resource_inventory_item_id and r.id<>new.id;
 perform public.assert_rental_resource_available_except(new.business_id,new.resource_inventory_item_id,
  new.quantity+other_quantity,new.rental_starts_at,new.rental_ends_at,buffer_minutes,new.booking_id);
 return new;
end $$;
revoke all on function public.guard_rental_return_resource_capacity() from public,anon,authenticated;
create trigger guard_rental_return_resource_capacity before insert or update of quantity,resource_inventory_item_id,rental_starts_at,rental_ends_at
 on public.booking_inventory_reservations for each row execute function public.guard_rental_return_resource_capacity();

create function public.guard_rental_return_banner_capacity() returns trigger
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
   and ((b.status in ('paid','confirmed') and r.rental_ends_at<=now())
     or exists(select 1 from public.rental_return_holds h where h.booking_id=b.id and h.business_id=b.business_id))));
 if reserved+new.quantity>stock then raise exception 'Banner already reserved' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function public.guard_rental_return_banner_capacity() from public,anon,authenticated;
create trigger guard_rental_return_banner_capacity before insert or update of quantity,banner_id,rental_starts_at,rental_ends_at
 on public.booking_themed_banner_reservations for each row execute function public.guard_rental_return_banner_capacity();
notify pgrst,'reload schema';
commit;
