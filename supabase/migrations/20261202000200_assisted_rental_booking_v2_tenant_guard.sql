begin;

-- V2 receives a server-built quote, but the canonical inventory reservation
-- function derives its tenant from p_items.  Bind every submitted listing to
-- the RPC tenant before that function can create any rows.
do $migration$
declare definition text;
begin
  select pg_get_functiondef('public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb)'::regprocedure)
    into definition;
  definition:=replace(definition,
    '  -- This canonical function owns inventory row locks, shared-resource capacity,',
    $guard$
  if exists(
    select 1
    from jsonb_array_elements(p_items) entry
    left join public.inventory_items item on item.id=(entry->>'inventoryItemId')::uuid
    where item.id is null or item.business_id is distinct from p_business_id
  ) then
    raise exception 'One or more selected rental items are unavailable.' using errcode='22023';
  end if;

  -- This canonical function owns inventory row locks, shared-resource capacity,$guard$);
  if position('One or more selected rental items are unavailable.' in definition)=0 then
    raise exception 'Unexpected V2 rental booking function definition; review tenant guard integration.';
  end if;
  if position('from public.job_addons where booking_id=v_created.booking_id' in definition)=0 then
    raise exception 'Unexpected V2 rental booking add-on count definition.';
  end if;
  definition:=replace(definition,
    'from public.job_addons where booking_id=v_created.booking_id',
    'from public.job_addons addon where addon.booking_id=v_created.booking_id');
  execute definition;
end $migration$;

notify pgrst,'reload schema';
commit;
