begin;

-- Keep one allocator and the installed pricing/body patches. Fail the migration
-- if an expected anchor changed, so this cannot silently bypass a future fix.
do $migration$
declare
 definition text;
 legacy_signature constant text:='public.create_public_booking_quantities_timed(jsonb,date,date,text,text,text,text,time,time,text,text,text,text)';
 mixed_signature constant text:='public.reserve_mixed_package_booking(uuid,uuid,jsonb,jsonb,jsonb)';
 legacy_guard constant text:=') then raise exception ''These rentals use some of the same equipment.';
 mapping_check constant text:=' if exists(
   select 1 from requested_rental_items requested
   left join';
begin
 definition:=pg_get_functiondef(legacy_signature::regprocedure);
 if strpos(definition,legacy_guard)=0 or strpos(definition,mapping_check)=0
   or strpos(definition,'p_notes text DEFAULT')=0
   or strpos(definition,'group by requirement.resource_inventory_item_id having count(distinct requested.inventory_item_id)>1')=0 then
  raise exception 'Unexpected canonical rental allocator definition';
 end if;

 definition:=replace(definition,'FUNCTION public.create_public_booking_quantities_timed(','FUNCTION public.allocate_timed_rental_booking(');
 definition:=replace(definition,'(p_items jsonb,','(p_mixed_business uuid, p_items jsonb,');
 -- Both the aggregate capacity check and the per-listing reservation writes
 -- use the same mapping captured for this transaction.
 definition:=replace(definition,'public.rental_listing_inventory_requirements','pg_temp.requested_rental_resource_mappings');
 definition:=replace(definition,mapping_check,$body$
 if p_mixed_business is not null and (v_business_id is distinct from p_mixed_business or exists(
   select 1 from requested_rental_items r left join public.inventory_items i on i.id=r.inventory_item_id
   where i.business_id is distinct from p_mixed_business
 )) then raise exception 'Selected equipment is unavailable in this workspace.' using errcode='22023'; end if;
 create temporary table requested_rental_resource_mappings on commit drop as
 select m.listing_inventory_item_id,m.resource_inventory_item_id,m.quantity_required
 from public.rental_listing_inventory_requirements m
 join requested_rental_items r on r.inventory_item_id=m.listing_inventory_item_id;
 if p_mixed_business is not null and exists(
   select 1 from pg_temp.requested_rental_resource_mappings m left join public.inventory_items i on i.id=m.resource_inventory_item_id
   where i.business_id is distinct from p_mixed_business or not i.active
 ) then raise exception 'Shared equipment is unavailable in this workspace.' using errcode='22023'; end if;
 if exists(
   select 1 from requested_rental_items requested
   left join$body$);
 definition:=replace(definition,legacy_guard,
  ') and p_mixed_business is null then raise exception ''These rentals use some of the same equipment.');
 execute definition;

 definition:=pg_get_functiondef(mixed_signature::regprocedure);
 if strpos(definition,'public.create_public_booking_quantities_timed(demand,')=0 then
  raise exception 'Unexpected mixed package reservation definition';
 end if;
 execute replace(definition,'public.create_public_booking_quantities_timed(demand,',
   'public.allocate_timed_rental_booking(p_business,demand,');
end
$migration$;

revoke all on function public.allocate_timed_rental_booking(uuid,jsonb,date,date,text,text,text,text,time,time,text,text,text,text)
 from public,anon,authenticated,service_role;

create or replace function public.create_public_booking_quantities_timed(
 p_items jsonb,p_rental_date date,p_rental_end_date date,p_first_name text,p_last_name text,
 p_email text,p_phone text,p_event_start_time time,p_event_end_time time,
 p_delivery_address text,p_delivery_city text,p_delivery_zip text,p_notes text default ''
) returns table(booking_id uuid,booking_number bigint)
language sql security definer set search_path=pg_catalog,public as $$
 select * from public.allocate_timed_rental_booking(null,p_items,p_rental_date,p_rental_end_date,p_first_name,p_last_name,
  p_email,p_phone,p_event_start_time,p_event_end_time,p_delivery_address,p_delivery_city,p_delivery_zip,p_notes);
$$;
revoke all on function public.create_public_booking_quantities_timed(jsonb,date,date,text,text,text,text,time,time,text,text,text,text)
 from public,anon,authenticated;
grant execute on function public.create_public_booking_quantities_timed(jsonb,date,date,text,text,text,text,time,time,text,text,text,text)
 to service_role;
notify pgrst,'reload schema';
commit;
