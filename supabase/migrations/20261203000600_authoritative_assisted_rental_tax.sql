begin;

-- Extend the installed reservation functions without changing inventory,
-- idempotency locks, consent or payment-request behavior.
do $migration$
declare
  definition text;
  updated text;
  booking_snapshot text := $sql$
    tax_snapshot=case when jsonb_typeof(p_details->'taxSnapshot')='object' then p_details->'taxSnapshot' else null end,
    taxable_subtotal_cents=(p_details->>'taxableSubtotalCents')::bigint,
  $sql$;
  item_snapshot text := $sql$
    tax_snapshot=(select line from jsonb_array_elements(p_details->'taxSnapshot'->'lines') line where line->>'id'=bi.inventory_item_id::text),
  $sql$;
  addon_tax text := $sql$
    coalesce((select (line->>'taxCents')::bigint from jsonb_array_elements(p_details->'taxSnapshot'->'lines') line where line->>'id'='addon:'||v_addon.id::text),0)
  $sql$;
  included_addon_tax text;
begin
  select pg_get_functiondef('public.create_assisted_rental_booking(uuid,uuid,jsonb,jsonb)'::regprocedure) into definition;
  included_addon_tax := 'case when p_details #>> ''{taxSnapshot,settings,displayMode}'' = ''inclusive'' then 0 else '||addon_tax||' end';
  updated := replace(definition, 'v_total:=v_subtotal-v_discount+v_delivery+v_tax;', $sql$
  if p_details ? 'taxSnapshot' and (
    v_subtotal is distinct from (select sum((line->>'amountCents')::bigint+(line->>'discountCents')::bigint) from jsonb_array_elements(p_details->'taxSnapshot'->'lines') line where line->>'id'<>'delivery')
    or v_tax is distinct from (select sum((line->>'taxCents')::bigint) from jsonb_array_elements(p_details->'taxSnapshot'->'lines') line)
  ) then raise exception 'The booking quote changed. Review the updated amounts.' using errcode='22023'; end if;
  v_total:=v_subtotal-v_discount+v_delivery+case when p_details #>> '{taxSnapshot,settings,displayMode}'='inclusive' then 0 else v_tax end;
  $sql$);
  updated := replace(updated, 'update public.booking_items bi set item_name_snapshot', 'update public.booking_items bi set '||item_snapshot||' item_name_snapshot');
  updated := replace(updated, 'update public.bookings set subtotal_cents', 'update public.bookings set '||booking_snapshot||' subtotal_cents');
  updated := replace(updated, 'md5(p_items::text||p_details::text)', 'md5(p_items::text||(p_details-''taxSnapshot'')::text)');
  updated := replace(updated, 'v_addon.quantity*v_addon.default_unit_price_cents,0,v_addon.quantity*v_addon.default_unit_price_cents)', 'v_addon.quantity*v_addon.default_unit_price_cents,'||addon_tax||',v_addon.quantity*v_addon.default_unit_price_cents+'||included_addon_tax||')');
  updated := replace(updated, '''tax_cents'',0,''total_cents'',v_addon.quantity*v_addon.default_unit_price_cents', '''tax_cents'','||addon_tax||',''total_cents'',v_addon.quantity*v_addon.default_unit_price_cents+'||included_addon_tax);
  if position('The booking quote changed.' in updated)=0 or position(item_snapshot in updated)=0 or position(booking_snapshot in updated)=0 or position(included_addon_tax in updated)=0
    or position('then null else now()+interval ''24 hours'' end' in updated)=0 then
    raise exception 'Unexpected assisted booking function definition.';
  end if;
  execute updated;

  select pg_get_functiondef('public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb)'::regprocedure) into definition;
  updated := replace(definition, 'v_total<>v_subtotal-v_discount+v_delivery+v_tax', 'v_total<>v_subtotal-v_discount+v_delivery+(case when p_quote #>> ''{taxSnapshot,settings,displayMode}''=''inclusive'' then 0 else v_tax end)');
  updated := replace(updated, '  -- The quote service has already checked eligibility.', $sql$
  -- Preserve the accepted price and tax evidence together. The reservation
  -- function independently checks availability and snapshots catalog pricing.
  if jsonb_typeof(p_quote->'taxSnapshot')='object' then
    update public.booking_items bi set
      unit_price_cents=(requested->>'unitPriceCents')::integer,
      tax_snapshot=line
      from jsonb_array_elements(p_items) requested
      join jsonb_array_elements(p_quote->'taxSnapshot'->'lines') line on line->>'id'=requested->>'inventoryItemId'
      where bi.booking_id=v_created.booking_id and bi.inventory_item_id=(requested->>'inventoryItemId')::uuid
      and bi.quantity*(requested->>'unitPriceCents')::bigint=(line->>'amountCents')::bigint+(line->>'discountCents')::bigint;
    if exists(select from public.booking_items bi where bi.booking_id=v_created.booking_id and bi.tax_snapshot is null) then
      raise exception 'The booking quote changed. Review the updated amounts.' using errcode='22023';
    end if;
  end if;

  -- The quote service has already checked eligibility.$sql$);
  updated := replace(updated, 'v_addon.quantity*v_addon.default_unit_price_cents+coalesce(v_addon.tax_cents::bigint,0)', 'v_addon.quantity*v_addon.default_unit_price_cents+case when p_quote #>> ''{taxSnapshot,settings,displayMode}''=''inclusive'' then 0 else coalesce(v_addon.tax_cents::bigint,0) end');
  if position('update public.booking_items bi set' in updated)=0 or position('v_total<>v_subtotal-v_discount+v_delivery+(case' in updated)=0
    or position('selected rental items are unavailable' in lower(updated))=0 then
    raise exception 'Unexpected V2 assisted booking function definition.';
  end if;
  execute updated;
end $migration$;

notify pgrst,'reload schema';
commit;
