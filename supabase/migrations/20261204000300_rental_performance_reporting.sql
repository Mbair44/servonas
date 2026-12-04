begin;

-- Preserve the category accepted when a rental line is created or swapped.
alter table public.booking_items add column rental_category_snapshot text;
create function public.capture_rental_reporting_category()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op='UPDATE' then
  if new.inventory_item_id is not distinct from old.inventory_item_id then return new; end if;
 end if;
 select coalesce(nullif(i.category,''),c.name) into new.rental_category_snapshot
 from public.bookings b
 join public.inventory_items i on i.business_id=b.business_id and i.id=new.inventory_item_id
 left join public.rental_inventory_categories c on c.business_id=b.business_id and c.id=i.category_id
 where b.id=new.booking_id;
 return new;
end;
$$;
revoke all on function public.capture_rental_reporting_category() from public,anon,authenticated;
create trigger capture_rental_reporting_category before insert or update of inventory_item_id
 on public.booking_items for each row execute function public.capture_rental_reporting_category();

create function public.rental_performance_booking_rows(p_business_id uuid,p_from timestamptz,p_to timestamptz)
returns table(booking_id uuid, payload jsonb)
language sql stable security invoker set search_path=public as $$
 select b.id,jsonb_build_object(
  'id',b.id,'total',coalesce(b.total_cents,0),'tax',coalesce(b.tax_cents,0),'delivery',coalesce(b.delivery_fee_cents,0),
  'operator',coalesce(b.operator_total_cents,0),'extras',coalesce(extras.amount,0),'discount',coalesce(b.discount_cents,0),
  'paid',coalesce(b.amount_paid_cents,0),'refunded',coalesce(b.refunded_cents,0),'completed',coalesce(j.status='completed',false),
  'snapshot',b.tax_snapshot,'items',coalesce(items.payload,'[]'::jsonb),
  'bundle',case when s.booking_id is not null then jsonb_build_object(
   'id',s.bundle_id,'booked',s.rental_subtotal_cents,'snapshot',s.bundle_snapshot,'selection',s.selection_snapshot) end
 )
 from bookings b
 left join jobs j on j.business_id=b.business_id and j.id=b.job_id
 left join booking_bundle_selections s on s.business_id=b.business_id and s.booking_id=b.id
 left join lateral (
  select sum(c.subtotal_cents) amount from booking_charge_lines c where c.business_id=b.business_id and c.booking_id=b.id
 ) extras on true
 left join lateral (
  select jsonb_agg(jsonb_build_object(
   'id',bi.id,'product',bi.inventory_item_id,'name',coalesce(bi.item_name_snapshot,i.name,'Historical rental'),
   'category',coalesce(bi.rental_category_snapshot,nullif(i.category,''),c.name),
   'categoryFallback',bi.rental_category_snapshot is null and coalesce(nullif(i.category,''),c.name) is not null,
   'units',bi.quantity,'gross',greatest(0,(bi.unit_price_cents::bigint+coalesce(bi.option_adjustment_cents,0)
     +coalesce(bi.duration_adjustment_cents,0))*bi.quantity),'operator',coalesce(bi.operator_charge_cents,0),
   'bundleWeight',a.allocated_rental_revenue_cents,'resources',coalesce(resources.payload,'[]'::jsonb)
  ) order by bi.id) payload
  from booking_items bi
  left join inventory_items i on i.id=bi.inventory_item_id and i.business_id=b.business_id
  left join rental_inventory_categories c on c.business_id=b.business_id and c.id=i.category_id
  left join booking_bundle_item_allocations a on a.booking_item_id=bi.id and a.business_id=b.business_id
  left join lateral (
   select jsonb_agg(jsonb_build_object('id',r.resource_inventory_item_id,'name',coalesce(r.resource_name_snapshot,ri.name,'Historical equipment'),
    'units',r.quantity,'weight',r.revenue_allocation_weight) order by r.resource_inventory_item_id) payload
   from booking_inventory_reservations r
   left join inventory_items ri on ri.business_id=b.business_id and ri.id=r.resource_inventory_item_id
   where r.business_id=b.business_id and r.booking_id=b.id and r.booking_item_id=bi.id
  ) resources on true
  where bi.booking_id=b.id and bi.status in ('paid','confirmed','completed','refunded')
 ) items on true
 where b.business_id=p_business_id and not b.is_test_booking
  and b.status in ('paid','confirmed','completed','refunded') and not coalesce(j.is_deleted or j.status='canceled',false)
  and (p_from is null or b.created_at>=p_from) and (p_to is null or b.created_at<p_to)
  and (auth.role()='service_role' or public.has_business_role(p_business_id,array['owner','admin','manager']))
 order by b.id;
$$;

-- Only durable post-booking offers are attributable. The first timestamps are
-- persisted once per offer and an applied amendment proves the realized sale.
create function public.rental_performance_upsell_rows(p_business_id uuid,p_from timestamptz,p_to timestamptz)
returns table(offer uuid, booking uuid, viewed boolean, selected boolean, completed boolean, revenue bigint)
language sql stable security invoker set search_path=public as $$
 select o.id,o.booking_id,
  coalesce(o.viewed_at>=p_from and o.viewed_at<p_to,false),
  coalesce(o.checkout_started_at>=p_from and o.checkout_started_at<p_to,false),
  a.applied_at is not null and coalesce(j.status='completed' and not j.is_deleted,false),
  case when a.applied_at is not null then o.discounted_price_cents::bigint else 0::bigint end
 from smart_upsell_offers o
 join bookings b on b.business_id=o.business_id and b.id=o.booking_id and not b.is_test_booking
 left join jobs j on j.business_id=b.business_id and j.id=b.job_id
 left join lateral (
  select m.applied_at from booking_amendments m
  where m.business_id=o.business_id and m.booking_id=o.booking_id and m.status='applied'
   and m.pricing_snapshot->>'smart_upsell_offer_id'=o.id::text
   and m.applied_at>=p_from and m.applied_at<p_to
  order by m.applied_at,m.id limit 1
 ) a on o.status='accepted' and b.status in ('paid','confirmed','completed','refunded')
  and not coalesce(j.is_deleted or j.status='canceled',false)
 where o.business_id=p_business_id
  and (auth.role()='service_role' or public.has_business_role(p_business_id,array['owner','admin','manager']))
  and (o.viewed_at>=p_from and o.viewed_at<p_to or o.checkout_started_at>=p_from and o.checkout_started_at<p_to or a.applied_at is not null)
 order by o.id;
$$;
revoke all on function public.rental_performance_booking_rows(uuid,timestamptz,timestamptz),
 public.rental_performance_upsell_rows(uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.rental_performance_booking_rows(uuid,timestamptz,timestamptz),
 public.rental_performance_upsell_rows(uuid,timestamptz,timestamptz) to authenticated,service_role;
-- Preserve the legacy report signature while closing its direct RPC access
-- to nonfinancial workspace roles.
do $migration$
declare definition text; anchor text:='where b.business_id=p_business_id and b.status';
begin
 if to_regprocedure('public.rental_inventory_performance(uuid)') is null then return; end if;
 definition:=pg_get_functiondef('public.rental_inventory_performance(uuid)'::regprocedure);
 if strpos(definition,anchor)=0 then raise exception 'Unexpected legacy rental performance definition'; end if;
 execute replace(definition,anchor,
  'where b.business_id=p_business_id and (auth.role()=''service_role'' or public.has_business_role(p_business_id,array[''owner'',''admin'',''manager''])) and b.status');
end;
$migration$;
notify pgrst,'reload schema';
commit;
