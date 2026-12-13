begin;

-- The service-only allocator receives a campaign marker, never a price or pricing date.
create function public.is_christmas_rental_line(
  items jsonb, tenant uuid, item_id uuid, item_name text, category text, delivery date, pickup date
) returns boolean language sql immutable set search_path=pg_catalog as $$
  select tenant='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
    and delivery<=date '2026-12-23' and pickup>=date '2026-12-26'
    and concat_ws(' ',item_name,category) ~* '(bounce|slide|combo|obstacle|inflatable)'
    and items @> jsonb_build_array(jsonb_build_object('inventoryItemId',item_id,'rentalOffer','christmas'));
$$;
revoke all on function public.is_christmas_rental_line(jsonb,uuid,uuid,text,text,date,date) from public,anon,authenticated;

-- Preserve the allocator's real dates, resource locks and transactional conflict checks.
do $migration$
declare
  definition text;
  item_offer text := 'public.is_christmas_rental_line(p_items,v_business_id,v_item.id,v_item.name,v_item.category,p_rental_date,p_rental_end_date)';
  row_offer text := 'public.is_christmas_rental_line(p_items,v_business_id,i.id,i.name,i.category,p_rental_date,p_rental_end_date)';
  snapshot_offer text := '(select public.is_christmas_rental_line(p_items,v_business_id,i.id,i.name,i.category,p_rental_date,p_rental_end_date) from public.inventory_items i where i.id=bi.inventory_item_id)';
begin
  select pg_get_functiondef('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'::regprocedure) into definition;
  if strpos(definition,'v_days>1 and not v_allow_multi')=0
     or strpos(definition,'resolve_rental_date_price(v_business_id,bi.inventory_item_id,p_rental_date)')=0
     or strpos(definition,'(v_days-1)*case')=0 then
    raise exception 'Unexpected timed allocator pricing definition';
  end if;
  definition:=replace(definition,'v_days>1 and not v_allow_multi',
    '(case when '||item_offer||' then v_days>4 else v_days>1 end) and not v_allow_multi');
  definition:=replace(definition,'resolve_rental_date_price(v_business_id,v_item.id,p_rental_date)',
    'resolve_rental_date_price(v_business_id,v_item.id,case when '||item_offer||' then date ''2026-12-25'' else p_rental_date end)');
  definition:=replace(definition,'resolve_rental_date_price(v_business_id,i.id,p_rental_date)',
    'resolve_rental_date_price(v_business_id,i.id,case when '||row_offer||' then date ''2026-12-25'' else p_rental_date end)');
  definition:=replace(definition,'resolve_rental_date_price(v_business_id,bi.inventory_item_id,p_rental_date)',
    'resolve_rental_date_price(v_business_id,bi.inventory_item_id,case when '||snapshot_offer||' then date ''2026-12-25'' else p_rental_date end)'
    ||' || case when '||snapshot_offer||' then jsonb_build_object(''christmasExtraDays'',v_days-4) else ''{}''::jsonb end');
  definition:=replace(definition,'(v_days-1)*v_additional',
    '(v_days-case when '||item_offer||' then 4 else 1 end)*v_additional');
  definition:=replace(definition,'(v_days-1)*case',
    '(v_days-case when '||row_offer||' then 4 else 1 end)*case');
  execute definition;
end $migration$;
commit;
