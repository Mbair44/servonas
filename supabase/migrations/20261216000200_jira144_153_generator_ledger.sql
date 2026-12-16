-- Shared generator reservations. Apply only after reviewing the read-only
-- reconciliation report in docs/jira144-153-generator-reconciliation.sql.
begin;

-- Preserve the canonical allocator contract while allowing a booking move to
-- exclude its own rows and validate the complete booking at the new window.
create function public.assert_rental_resource_available_except(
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
  and b.status in ('pending_payment','paid','confirmed')
  and r.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
  and r.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start;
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
create or replace function public.assert_rental_resource_available(
 p_business uuid,p_resource uuid,p_quantity bigint,p_start timestamptz,p_end timestamptz,p_buffer integer
) returns void language plpgsql set search_path=pg_catalog,public as $$
begin
 perform public.assert_rental_resource_available_except(p_business,p_resource,p_quantity,p_start,p_end,p_buffer,null);
end $$;

-- Match the assisted-payment expiration policy. An undated or never-expiring
-- request remains a hold until its status changes.
create function public.generator_booking_reserves(b public.bookings)
returns boolean language sql stable set search_path=pg_catalog,public as $$
 select b.status in ('paid','confirmed') or (b.status='pending_payment' and
  (coalesce(b.payment_request_never_expires,false) or b.payment_request_expires_at is null
   or b.payment_request_expires_at>now() or coalesce(b.amount_paid_cents,0)>=coalesce(b.deposit_cents,0)
   -- Conflicting payment evidence requires review rather than releasing stock.
   or (select coalesce(sum(greatest(coalesce(p.amount_cents,0)-coalesce(p.refunded_amount_cents,0),0)),0) from public.payments p where p.business_id=b.business_id
    and (p.booking_id=b.id or (p.booking_id is null and b.job_id is not null and p.job_id=b.job_id))
    and p.status in ('succeeded','partially_refunded','refunded')
   )>coalesce(b.amount_paid_cents,0)))
$$;

-- Called by both origins and by reconciliation. Job-only lines require a
-- linked booking because the authoritative ledger is booking-scoped.
create function public.sync_generator_inventory(p_addon uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare a public.job_addons%rowtype; b public.bookings%rowtype; listing uuid; r record; buffer_minutes integer;
begin
 select * into a from public.job_addons where id=p_addon;
 if not found then return; end if;
 if a.booking_id is not null then
  select * into b from public.bookings where id=a.booking_id and business_id=a.business_id for update;
 else
  select * into b from public.bookings where job_id=a.job_id and business_id=a.business_id for update;
 end if;
 if b.id is null then
  if exists(select 1 from public.job_addon_catalog c where c.id=a.catalog_id and c.business_id=a.business_id and c.is_power_generator)
  then raise exception 'Generator add-ons require a linked rental booking.'; end if;
  return;
 end if;
 if a.booking_id is not null and a.job_id is not null and b.job_id is distinct from a.job_id then
  raise exception 'Generator booking and job do not match.'; end if;
 select p.inventory_item_id into listing from public.rental_generator_profiles p
 join public.job_addon_catalog c on c.id=p.catalog_id and c.business_id=p.business_id and c.is_power_generator
 where p.business_id=a.business_id and p.catalog_id=a.catalog_id for share of p,c;
 -- Lock old and new resources in the same order before replacing rows.
 for r in select resource_inventory_item_id id from (
  select resource_inventory_item_id from public.booking_inventory_reservations
   where business_id=a.business_id and job_addon_id=a.id
  union
  select resource_inventory_item_id from public.rental_listing_inventory_requirements
   where business_id=a.business_id and listing_inventory_item_id=listing
 ) resources order by id loop
  perform pg_advisory_xact_lock(hashtextextended(r.id::text,0));
 end loop;
 delete from public.booking_inventory_reservations where business_id=a.business_id and job_addon_id=a.id;
 if not public.generator_booking_reserves(b) then return; end if;
 if not exists(select 1 from public.job_addon_catalog c where c.id=a.catalog_id and c.business_id=a.business_id and c.is_power_generator)
 then return; end if;
 if listing is null or not exists(select 1 from public.inventory_items where id=listing and business_id=a.business_id and active)
  or not exists(select 1 from public.rental_listing_inventory_requirements where business_id=a.business_id and listing_inventory_item_id=listing)
 then raise exception 'Generator physical inventory is not configured.'; end if;
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=a.business_id;
 for r in select resource_inventory_item_id,quantity_required from public.rental_listing_inventory_requirements
  where business_id=a.business_id and listing_inventory_item_id=listing order by resource_inventory_item_id loop
  perform public.assert_rental_resource_available(a.business_id,r.resource_inventory_item_id,
   r.quantity_required::bigint*a.quantity,b.rental_starts_at,b.rental_ends_at,coalesce(buffer_minutes,60));
  insert into public.booking_inventory_reservations(business_id,booking_id,job_addon_id,listing_inventory_item_id,
   resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  values(a.business_id,b.id,a.id,listing,r.resource_inventory_item_id,r.quantity_required*a.quantity,1,
   b.rental_starts_at,b.rental_ends_at);
 end loop;
end $$;

create function public.sync_generator_inventory_trigger()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op='INSERT' and not exists(select 1 from public.job_addon_catalog c
  where c.id=new.catalog_id and c.business_id=new.business_id and c.is_power_generator) then return new; end if;
 if tg_op='UPDATE' and not exists(select 1 from public.job_addon_catalog c
  where c.business_id=new.business_id and c.id in (old.catalog_id,new.catalog_id) and c.is_power_generator)
  and not exists(select 1 from public.booking_inventory_reservations r where r.job_addon_id=new.id) then return new; end if;
 if tg_op='UPDATE' and new.booking_id is not distinct from old.booking_id
  and new.business_id is not distinct from old.business_id and new.catalog_id is not distinct from old.catalog_id
  and new.quantity is not distinct from old.quantity and new.origin is not distinct from old.origin
  and new.job_id is not distinct from old.job_id then return new; end if;
 if tg_op='UPDATE' and new.booking_id is not distinct from old.booking_id
  and new.business_id is not distinct from old.business_id and new.catalog_id is not distinct from old.catalog_id
  and new.quantity is not distinct from old.quantity and new.origin is not distinct from old.origin
  and new.job_id is distinct from old.job_id and old.job_id is null
  and exists(select 1 from public.bookings b where b.id=new.booking_id and b.business_id=new.business_id and b.job_id=new.job_id)
 then return new; end if;
 if tg_op='UPDATE' and (new.booking_id is distinct from old.booking_id or new.business_id is distinct from old.business_id
  or new.job_id is distinct from old.job_id) then
  raise exception 'Add-on associations cannot be moved.' using errcode='22023'; end if;
 perform public.sync_generator_inventory(new.id);
 return new;
end $$;
drop trigger reserve_customer_generator_inventory on public.job_addons;
drop trigger refresh_customer_generator_inventory on public.job_addons;
create trigger shared_generator_inventory after insert or update of quantity,catalog_id,origin,booking_id,job_id
 on public.job_addons for each row execute function public.sync_generator_inventory_trigger();

-- A booking-window change validates the whole physical ledger, including
-- rental items sharing the generator resource, before moving any rows.
create function public.sync_generator_booking_window()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare r record; a record; buffer_minutes integer;
begin
 if not exists(select 1 from public.job_addons j join public.job_addon_catalog c
  on c.id=j.catalog_id and c.business_id=j.business_id and c.is_power_generator
  where j.business_id=new.business_id and (j.booking_id=new.id or
   (j.booking_id is null and j.job_id=new.job_id))) then return new; end if;
 -- Historical rows remain available as evidence; inactive statuses do not
 -- consume capacity in the canonical allocator.
 if new.rental_ends_at<=now() then return new; end if;
 if not public.generator_booking_reserves(new) then
  delete from public.booking_inventory_reservations where business_id=new.business_id and booking_id=new.id and job_addon_id is not null;
  return new;
 end if;
 if not public.generator_booking_reserves(old) then
  for a in select j.id from public.job_addons j join public.job_addon_catalog c
   on c.id=j.catalog_id and c.business_id=j.business_id and c.is_power_generator
   where j.business_id=new.business_id and (j.booking_id=new.id or (j.booking_id is null and j.job_id=new.job_id))
   order by j.id loop
   perform public.sync_generator_inventory(a.id);
  end loop;
 end if;
 if new.rental_starts_at is not distinct from old.rental_starts_at
  and new.rental_ends_at is not distinct from old.rental_ends_at then return new; end if;
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=new.business_id;
 for r in select resource_inventory_item_id id,sum(quantity)::bigint quantity
  from public.booking_inventory_reservations where business_id=new.business_id and booking_id=new.id
  group by resource_inventory_item_id order by resource_inventory_item_id loop
  perform public.assert_rental_resource_available_except(new.business_id,r.id,r.quantity,
   new.rental_starts_at,new.rental_ends_at,coalesce(buffer_minutes,60),new.id);
 end loop;
 update public.booking_inventory_reservations set rental_starts_at=new.rental_starts_at,rental_ends_at=new.rental_ends_at
 where business_id=new.business_id and booking_id=new.id and job_addon_id is not null;
 return new;
end $$;
create trigger shared_generator_booking_window after update of status,rental_starts_at,rental_ends_at on public.bookings
 for each row when (old.status is distinct from new.status or old.rental_starts_at is distinct from new.rental_starts_at
  or old.rental_ends_at is distinct from new.rental_ends_at)
 execute function public.sync_generator_booking_window();

-- Profitability snapshots remain immutable. Permit only future add-on
-- operational reservations to follow accepted changes after a financial
-- snapshot has been captured. Rental-item and historical guards stay intact.
create or replace function public.prevent_captured_rental_inventory_mutation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_booking uuid; addon uuid; window_end timestamptz;
begin
 if tg_table_name='booking_inventory_reservations' then
  if tg_op='DELETE' then addon:=old.job_addon_id;window_end:=old.rental_ends_at;
  else addon:=new.job_addon_id;window_end:=new.rental_ends_at; end if;
  if addon is not null and window_end>now() and (tg_op<>'UPDATE' or old.rental_ends_at>now()) then
   if tg_op<>'UPDATE' then return coalesce(new,old); end if;
   if (to_jsonb(new)-'rental_starts_at'-'rental_ends_at')=
      (to_jsonb(old)-'rental_starts_at'-'rental_ends_at') then return new; end if;
  end if;
 end if;
 v_booking:=coalesce(new.booking_id,old.booking_id);
 if exists(select 1 from public.booking_profitability_snapshots where booking_id=v_booking)
 then raise exception 'Captured rental inventory cannot be amended after completion. Reopen the job and use a controlled adjustment.'; end if;
 return coalesce(new,old);
end $$;

-- Changing a mapping underneath live reservations would strand their old
-- physical resources. Require an explicit controlled reconciliation first.
create function public.guard_live_generator_mapping()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare tenant uuid; catalog uuid;
begin
 if tg_op='UPDATE' and new.business_id=old.business_id and new.catalog_id=old.catalog_id
  and new.inventory_item_id is not distinct from old.inventory_item_id then return new; end if;
 tenant:=old.business_id; catalog:=old.catalog_id;
 if exists(select 1 from public.job_addons a join public.booking_inventory_reservations r
  on r.job_addon_id=a.id and r.business_id=a.business_id
  join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
  where a.business_id=tenant and a.catalog_id=catalog and b.status in ('pending_payment','paid','confirmed'))
 then raise exception 'Resolve active generator reservations before changing its physical mapping.'; end if;
 return coalesce(new,old);
end $$;
create trigger guard_live_generator_mapping before update or delete on public.rental_generator_profiles
 for each row execute function public.guard_live_generator_mapping();

create function public.guard_live_generator_requirements()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare tenant uuid; listing uuid; r record;
begin
 if tg_op='UPDATE' and new.business_id=old.business_id and new.listing_inventory_item_id=old.listing_inventory_item_id
  and new.resource_inventory_item_id=old.resource_inventory_item_id and new.quantity_required=old.quantity_required
 then return new; end if;
 -- Lock both profiles when a requirement is moved between listings.
 for r in select p.business_id,p.catalog_id from public.rental_generator_profiles p
  where (tg_op<>'INSERT' and p.business_id=old.business_id and p.inventory_item_id=old.listing_inventory_item_id)
     or (tg_op<>'DELETE' and p.business_id=new.business_id and p.inventory_item_id=new.listing_inventory_item_id)
  order by p.business_id,p.catalog_id for update
 loop
  if exists(select 1 from public.job_addons a join public.booking_inventory_reservations x
   on x.job_addon_id=a.id and x.business_id=a.business_id
   join public.bookings b on b.id=x.booking_id and b.business_id=x.business_id
   where a.business_id=r.business_id and a.catalog_id=r.catalog_id and b.status in ('pending_payment','paid','confirmed'))
  then raise exception 'Resolve active generator reservations before changing physical requirements.'; end if;
 end loop;
 return coalesce(new,old);
end $$;
create trigger guard_live_generator_requirements before insert or update or delete on public.rental_listing_inventory_requirements
 for each row execute function public.guard_live_generator_requirements();

create function public.guard_live_generator_catalog()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.is_power_generator is distinct from old.is_power_generator and exists(
  select 1 from public.job_addons a join public.bookings b on b.business_id=a.business_id
   and (b.id=a.booking_id or (a.booking_id is null and b.job_id=a.job_id))
  where a.business_id=old.business_id and a.catalog_id=old.id and b.status in ('pending_payment','paid','confirmed'))
 then raise exception 'Resolve active bookings before changing generator classification.'; end if;
 return new;
end $$;
create trigger guard_live_generator_catalog before update of is_power_generator on public.job_addon_catalog
 for each row execute function public.guard_live_generator_catalog();


-- Read-only report and the identical preflight query in docs share the same
-- classification. Historical and expired bookings are never backfilled.
create function public.generator_inventory_reconciliation_report()
returns table(business_id uuid,booking_number bigint,booking_id uuid,addon_id uuid,catalog_id uuid,
 listing_id uuid,booking_status text,starts_at timestamptz,ends_at timestamptz,
 payment_request_expires_at timestamptz,payment_request_never_expires boolean,
 reconciliation_state text,conflicting_resources jsonb)
language sql stable set search_path=pg_catalog,public as $report$
with
addons as (
 select a.id addon_id,a.business_id,a.quantity,a.catalog_id,b.id booking_id,b.booking_number,
  b.status,b.rental_starts_at starts_at,b.rental_ends_at ends_at,b.payment_request_expires_at,
  b.payment_request_never_expires,b.amount_paid_cents,b.deposit_cents,
  p.inventory_item_id listing_id,i.active listing_active,coalesce(s.buffer_minutes,60) buffer_minutes,
  coalesce(s.timezone,'America/Phoenix') zone,
  (select coalesce(sum(greatest(coalesce(pay.amount_cents,0)-coalesce(pay.refunded_amount_cents,0),0)),0) from public.payments pay where pay.business_id=a.business_id
   and (pay.booking_id=b.id or (pay.booking_id is null and b.job_id is not null and pay.job_id=b.job_id))
   and pay.status in ('succeeded','partially_refunded','refunded')
  )>coalesce(b.amount_paid_cents,0) payment_evidence_conflict
 from public.job_addons a
 join public.job_addon_catalog c on c.id=a.catalog_id and c.business_id=a.business_id and c.is_power_generator
 left join lateral (
  select b.* from public.bookings b where b.business_id=a.business_id and
   (b.id=a.booking_id or (a.booking_id is null and b.job_id=a.job_id))
  order by b.id limit 1
 ) b on true
 left join public.rental_generator_profiles p on p.business_id=a.business_id and p.catalog_id=a.catalog_id
 left join public.inventory_items i on i.id=p.inventory_item_id and i.business_id=a.business_id
 left join public.booking_settings s on s.business_id=a.business_id
),
desired as (
 select a.addon_id,a.business_id,a.booking_id,a.listing_id,q.resource_inventory_item_id resource_id,
  q.quantity_required::bigint*a.quantity quantity,a.starts_at,a.ends_at,a.buffer_minutes
 from addons a join public.rental_listing_inventory_requirements q
  on q.business_id=a.business_id and q.listing_inventory_item_id=a.listing_id
),
base as (
 select a.*,
 case
  when a.booking_id is null then 'unlinked'
  when a.status not in ('pending_payment','paid','confirmed') then 'excluded_'||a.status
  when a.starts_at is null or a.ends_at is null or a.ends_at<=a.starts_at then 'invalid_window'
  when a.ends_at<=now() then 'historical'
  when a.status='pending_payment' and not coalesce(a.payment_request_never_expires,false)
   and a.payment_request_expires_at<=now() and coalesce(a.amount_paid_cents,0)<coalesce(a.deposit_cents,0)
   and a.payment_evidence_conflict then 'payment_mismatch'
  when a.status='pending_payment' and not coalesce(a.payment_request_never_expires,false)
   and a.payment_request_expires_at is not null and a.payment_request_expires_at<=now()
   and coalesce(a.amount_paid_cents,0)<coalesce(a.deposit_cents,0) then 'expiry_due'
  when a.listing_id is null or not coalesce(a.listing_active,false) or not exists(select 1 from desired d where d.addon_id=a.addon_id)
   then 'unmapped'
  when exists(select 1 from public.booking_inventory_reservations r where r.job_addon_id=a.addon_id)
   then case when not exists(
    (select d.business_id,d.booking_id,d.listing_id,d.resource_id,d.quantity,d.starts_at,d.ends_at from desired d where d.addon_id=a.addon_id
     except select r.business_id,r.booking_id,r.listing_inventory_item_id,r.resource_inventory_item_id,r.quantity::bigint,r.rental_starts_at,r.rental_ends_at
      from public.booking_inventory_reservations r where r.job_addon_id=a.addon_id)
    union all
    (select r.business_id,r.booking_id,r.listing_inventory_item_id,r.resource_inventory_item_id,r.quantity::bigint,r.rental_starts_at,r.rental_ends_at
      from public.booking_inventory_reservations r where r.job_addon_id=a.addon_id
     except select d.business_id,d.booking_id,d.listing_id,d.resource_id,d.quantity,d.starts_at,d.ends_at from desired d where d.addon_id=a.addon_id)
   ) then 'already_reserved' else 'incomplete' end
  else 'missing'
 end state
 from addons a
),
planned as (
 select d.* from desired d join base b on b.addon_id=d.addon_id where b.state='missing'
),
occupancy as (
 select r.business_id,r.resource_inventory_item_id resource_id,r.quantity::bigint quantity,
  r.rental_starts_at starts_at,r.rental_ends_at ends_at
 from public.booking_inventory_reservations r join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
 where b.status in ('pending_payment','paid','confirmed')
 union all
 select business_id,resource_id,quantity,starts_at,ends_at from planned
),
targets as (
 select * from planned
 union all
 select d.* from desired d join base b on b.addon_id=d.addon_id where b.state='already_reserved'
),
risk as (
 select distinct p.addon_id,p.resource_id
 from targets p left join public.inventory_items i on i.id=p.resource_id and i.business_id=p.business_id
 join addons a on a.addon_id=p.addon_id
 where i.id is null or not coalesce(i.active,false)
  or exists(select 1 from public.blocked_dates d where d.inventory_item_id=p.resource_id
   and d.blocked_date between (p.starts_at at time zone a.zone)::date and (p.ends_at at time zone a.zone)::date)
  or exists(select 1 from public.booking_amendment_inventory_holds h join public.booking_amendments m
   on m.id=h.amendment_id and m.business_id=h.business_id
   where h.business_id=p.business_id and h.resource_inventory_item_id=p.resource_id
    and m.status in ('pending_payment','payment_processing') and m.expires_at>now()
    and h.rental_starts_at<p.ends_at+make_interval(mins=>p.buffer_minutes)
    and h.rental_ends_at+make_interval(mins=>p.buffer_minutes)>p.starts_at)
  or exists(
   -- Peak simultaneous use, including all proposed additions. A long rental
   -- overlapping two disjoint bookings must not count both at once.
   select 1 from (
    select p.starts_at point
    union
    select o.starts_at-make_interval(mins=>p.buffer_minutes) from occupancy o
     where o.business_id=p.business_id and o.resource_id=p.resource_id
   ) points
   where point>=p.starts_at and point<p.ends_at and
    (select coalesce(sum(o.quantity),0) from occupancy o
     where o.business_id=p.business_id and o.resource_id=p.resource_id
      and o.starts_at-make_interval(mins=>p.buffer_minutes)<=point
      and o.ends_at+make_interval(mins=>p.buffer_minutes)>point)>i.stock_quantity
  )
)
select b.business_id,b.booking_number,b.booking_id,b.addon_id,b.catalog_id,b.listing_id,b.status::text,
 b.starts_at,b.ends_at,b.payment_request_expires_at,b.payment_request_never_expires,
 case when b.state='already_reserved' and exists(select 1 from risk r where r.addon_id=b.addon_id) then 'existing_conflict'
  when b.state='missing' and exists(select 1 from risk r where r.addon_id=b.addon_id)
  then 'conflict' when b.state='missing' then 'ready'
  when b.state='historical' and not exists(select 1 from public.booking_inventory_reservations r where r.job_addon_id=b.addon_id)
   then 'historical_missing'
  else b.state end reconciliation_state,
 coalesce((select jsonb_agg(r.resource_id) from risk r where r.addon_id=b.addon_id),'[]'::jsonb) conflicting_resources
from base b order by b.business_id,b.booking_number,b.addon_id
$report$;

create function public.reconcile_generator_inventory()
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare r record; affected integer:=0;
begin
 -- Serialize against all ledger writers for the resources being reconciled
 -- through sync_generator_inventory. Its locked checks are authoritative even
 -- if the report becomes stale after this preflight.
 if exists(select 1 from public.generator_inventory_reconciliation_report()
  where reconciliation_state in ('conflict','existing_conflict','incomplete','unmapped','invalid_window','unlinked','payment_mismatch'))
 then raise exception 'Generator reconciliation requires manual review. Run the read-only report.'; end if;
 for r in select addon_id from public.generator_inventory_reconciliation_report()
  where reconciliation_state='ready' order by business_id,booking_id,addon_id loop
  perform public.sync_generator_inventory(r.addon_id);
  affected:=affected+1;
 end loop;
 return affected;
end $$;

revoke all on function public.assert_rental_resource_available(uuid,uuid,bigint,timestamptz,timestamptz,integer),
 public.assert_rental_resource_available_except(uuid,uuid,bigint,timestamptz,timestamptz,integer,uuid),
 public.prevent_captured_rental_inventory_mutation(),
 public.generator_booking_reserves(public.bookings),public.sync_generator_inventory(uuid),
 public.sync_generator_inventory_trigger(),public.sync_generator_booking_window(),
 public.guard_live_generator_mapping(),public.guard_live_generator_requirements(),public.guard_live_generator_catalog(),
 public.generator_inventory_reconciliation_report(),public.reconcile_generator_inventory() from public,anon,authenticated;
grant execute on function public.generator_inventory_reconciliation_report(),public.reconcile_generator_inventory() to service_role;
-- Fail atomically on conflicts or incomplete mappings. No price, tax, or
-- electrical snapshot is rewritten by this backfill.
select public.reconcile_generator_inventory();
notify pgrst,'reload schema';
commit;
