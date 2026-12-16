-- Read-only preflight. Run against the target database before the migration.
-- Review every state other than ready/already_reserved and historical/excluded.
-- Booking numbers are tenant-scoped in this report; verify the business ID.
with
addons as (
 select a.id addon_id,a.business_id,a.quantity,a.catalog_id,b.id booking_id,b.booking_number,
  b.status,b.rental_starts_at starts_at,b.rental_ends_at ends_at,b.payment_request_expires_at,
  b.payment_request_never_expires,b.amount_paid_cents,b.deposit_cents,
  p.inventory_item_id listing_id,i.active listing_active,coalesce(s.buffer_minutes,60) buffer_minutes,
  coalesce(s.timezone,'America/Phoenix') zone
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
select b.business_id,b.booking_number,b.booking_id,b.addon_id,b.catalog_id,b.listing_id,b.status,
 b.starts_at,b.ends_at,b.payment_request_expires_at,b.payment_request_never_expires,
 case when b.state='already_reserved' and exists(select 1 from risk r where r.addon_id=b.addon_id) then 'existing_conflict'
  when b.state='missing' and exists(select 1 from risk r where r.addon_id=b.addon_id)
  then 'conflict' when b.state='missing' then 'ready'
  when b.state='historical' and not exists(select 1 from public.booking_inventory_reservations r where r.job_addon_id=b.addon_id)
   then 'historical_missing'
  else b.state end reconciliation_state,
 coalesce((select jsonb_agg(r.resource_id) from risk r where r.addon_id=b.addon_id),'[]'::jsonb) conflicting_resources
from base b order by b.business_id,b.booking_number,b.addon_id;

-- Targeted expiration evidence for Copper State Bounce. No row means the
-- catalog/booking association needs investigation. Never infer a deadline
-- from the event date or origin.
select b.booking_number,b.status,b.payment_request_expires_at,b.payment_request_never_expires,
 b.amount_paid_cents,b.deposit_cents,b.rental_starts_at,b.rental_ends_at,
 case when b.status in ('paid','confirmed') then 'active'
  when b.status<>'pending_payment' then 'excluded'
  when not coalesce(b.payment_request_never_expires,false) and b.payment_request_expires_at is not null
   and b.payment_request_expires_at<=now() and coalesce(b.amount_paid_cents,0)<coalesce(b.deposit_cents,0)
   then 'expiry_due_review' else 'active_pending' end expected_policy
from public.bookings b
where b.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid and b.booking_number in (106,129,143)
order by b.booking_number;
