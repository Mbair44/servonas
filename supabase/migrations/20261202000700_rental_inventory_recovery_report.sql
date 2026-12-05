-- Read-only extension of inventory reporting. Reuse immutable bundle line prices
-- and physical reservation weights. No backfill or changes to payment writes.
create function public.rental_inventory_recovery_report(p_business_id uuid)
returns table(kind text, item_id uuid, bookings bigint, units bigint,
  booked_cents bigint, direct_cents bigint, package_cents bigint)
language sql stable security invoker set search_path=public as $$
with eligible as (
  select b.id,b.total_cents,s.bundle_id,s.booking_id is not null as is_package,
    j.status='completed' and not j.is_deleted as completed,
    greatest(0,b.total_cents-coalesce(b.tax_cents,0)-coalesce(b.delivery_fee_cents,0)
      -coalesce(b.operator_total_cents,0)-coalesce(addons.subtotal,0))::numeric as rental,
    greatest(0,least(b.total_cents,coalesce(b.amount_paid_cents,0))-coalesce(b.refunded_cents,0))::numeric as cash
  from bookings b
  left join jobs j on j.id=b.job_id and j.business_id=b.business_id
  left join booking_bundle_selections s on s.booking_id=b.id and s.business_id=b.business_id
  left join lateral (
    select sum(c.subtotal_cents) subtotal from booking_charge_lines c
    where c.business_id=b.business_id and c.booking_id=b.id
  ) addons on true
  where b.business_id=p_business_id and not b.is_test_booking
    and b.status in ('pending_payment','paid','confirmed','completed','refunded')
    and (auth.role()='service_role' or public.has_business_role(p_business_id,array['owner','admin','manager']))
), physical as (
  select e.*, bi.id line_id, coalesce(r.resource_inventory_item_id,bi.inventory_item_id) resource_id,
    coalesce(r.quantity,bi.quantity) quantity,
    coalesce(a.allocated_rental_revenue_cents,bi.unit_price_cents::numeric*bi.quantity) *
      coalesce(r.revenue_allocation_weight,1) /
      sum(coalesce(r.revenue_allocation_weight,1)) over(partition by bi.id) as weight
  from eligible e join booking_items bi on bi.booking_id=e.id
  left join booking_bundle_item_allocations a on a.booking_item_id=bi.id and a.business_id=p_business_id
  left join booking_inventory_reservations r on r.booking_item_id=bi.id and r.business_id=p_business_id
  where bi.status in ('pending_payment','paid','confirmed','completed','refunded')
), weights as (
  select p.*,sum(weight) over(partition by id) total_weight,
    sum(weight) over(partition by id order by line_id,resource_id rows unbounded preceding) running,
    row_number() over(partition by id order by line_id,resource_id) position,
    count(*) over(partition by id) line_count
  from physical p
), shares as (
  select w.*,case when total_weight>0 then running/total_weight else position::numeric/line_count end cumulative,
    case when total_weight>0 then (running-weight)/total_weight else (position-1)::numeric/line_count end preceding,
    coalesce(round(rental*cash/nullif(total_cents,0)),0) collected
  from weights w
), attributed as (
  select s.*,round(collected*cumulative)-round(collected*preceding) allocated,
    round(rental*cumulative)-round(rental*preceding) booked
  from shares s
)
select 'product',resource_id,count(distinct id) filter(where completed),coalesce(sum(quantity) filter(where completed),0)::bigint,
  sum(booked)::bigint,coalesce(sum(allocated) filter(where not is_package),0)::bigint,
  coalesce(sum(allocated) filter(where is_package),0)::bigint
from attributed group by resource_id
union all
select 'package',bundle_id,count(distinct id) filter(where completed),count(distinct id) filter(where collected>0),
  sum(booked)::bigint,0::bigint,sum(allocated)::bigint
from attributed where bundle_id is not null group by bundle_id;
$$;
revoke all on function public.rental_inventory_recovery_report(uuid) from public,anon;
grant execute on function public.rental_inventory_recovery_report(uuid) to authenticated,service_role;
