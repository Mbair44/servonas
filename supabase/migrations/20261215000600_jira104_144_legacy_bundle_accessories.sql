begin;
-- Keep legacy configurable bundles on their existing allocator and attach
-- catalog accessories in the same transaction.
create function public.create_bundle_booking_with_accessories(
 p_business_id uuid,p_bundle_id uuid,p_items jsonb,p_line_allocations jsonb,p_details jsonb,
 p_bundle_snapshot jsonb,p_selection_snapshot jsonb,p_weekday_price_cents integer,p_upgrade_cents integer,
 p_addon_cents integer,p_rental_subtotal_cents integer,p_accessories jsonb
) returns table(booking_id uuid,booking_number bigint)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare created record;
begin
 if jsonb_typeof(p_accessories->'lines') is distinct from 'array' or exists(
  select 1 from jsonb_array_elements(p_accessories->'lines') x where x->>'kind' is distinct from 'addon'
 ) then raise exception 'Invalid bundle accessories.' using errcode='22023'; end if;
 select * into strict created from public.create_bundle_booking(p_business_id,p_bundle_id,p_items,p_line_allocations,
  p_details,p_bundle_snapshot,p_selection_snapshot,p_weekday_price_cents,p_upgrade_cents,p_addon_cents,p_rental_subtotal_cents);
 perform public.attach_jira104_checkout_accessories(p_business_id,created.booking_id,p_accessories);
 return query select created.booking_id,created.booking_number;
end $$;
revoke all on function public.create_bundle_booking_with_accessories(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer,integer,integer,integer,jsonb)
 from public,anon,authenticated;
grant execute on function public.create_bundle_booking_with_accessories(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer,integer,integer,integer,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
