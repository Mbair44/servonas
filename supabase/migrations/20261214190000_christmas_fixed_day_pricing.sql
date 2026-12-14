begin;

-- Keep the campaign marker tenant-scoped and tied to the exact occupied dates.
-- This function is evaluated at allocation, so expired links cannot create bookings.
create or replace function public.is_christmas_rental_line(
  items jsonb, tenant uuid, item_id uuid, item_name text, category text, delivery date, pickup date
) returns boolean language sql stable set search_path=pg_catalog as $$
  select tenant='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
    and (now() at time zone 'America/Phoenix')::date<=date '2026-12-22'
    and delivery=date '2026-12-23' and pickup=date '2026-12-26'
    and concat_ws(' ',item_name,category) ~* '(bounce|slide|combo|obstacle|inflatable)'
    and items @> jsonb_build_array(jsonb_build_object('inventoryItemId',item_id,'rentalOffer','christmas'));
$$;
revoke all on function public.is_christmas_rental_line(jsonb,uuid,uuid,text,text,date,date) from public,anon,authenticated;

-- The allocator already reserves resources through p_rental_end_date and uses
-- v_days-4 for the promotional charge. Change only its three pricing lookups.
do $migration$
declare definition text;
  item_offer text := 'public.is_christmas_rental_line(p_items,v_business_id,v_item.id,v_item.name,v_item.category,p_rental_date,p_rental_end_date)';
begin
  select pg_get_functiondef('public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)'::regprocedure) into definition;
  if (length(definition)-length(replace(definition,'date ''2026-12-25''',''))) / length('date ''2026-12-25''') <> 3
    or strpos(definition,'public.is_christmas_rental_line')=0
    or strpos(definition,'v_days>v_max_days')=0 then
    raise exception 'Unexpected Christmas allocator definition: date lookups %, offer %, max-days %',
      (length(definition)-length(replace(definition,'date ''2026-12-25''',''))) / length('date ''2026-12-25'''),
      strpos(definition,'public.is_christmas_rental_line'),strpos(definition,'v_days>v_max_days');
  end if;
  definition:=replace(definition,'date ''2026-12-25''','p_rental_date');
  definition:=replace(definition,'v_days>v_max_days','(case when '||item_offer||' then 1 else v_days end)>v_max_days');
  execute definition;
end $migration$;
commit;
