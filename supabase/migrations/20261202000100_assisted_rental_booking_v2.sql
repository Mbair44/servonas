begin;

-- Versioned entry point for server-authoritative assisted/mobile rentals.
-- The legacy RPC remains unchanged for existing web callers. Only service_role
-- may call v2; the API constructs p_quote after its own tenant-scoped quote
-- and availability revalidation.
create or replace function public.create_assisted_rental_booking_v2(
  p_business_id uuid,
  p_request_key uuid,
  p_items jsonb,
  p_quote jsonb
) returns table(booking_id uuid,booking_number bigint)
language plpgsql security definer set search_path=public as $$
declare
  v_created record; v_addon record; v_addon_id uuid;
  v_start_date date; v_end_date date; v_start_time time; v_end_time time;
  v_subtotal bigint; v_discount bigint; v_delivery bigint; v_tax bigint;
  v_total bigint; v_deposit bigint; v_balance bigint; v_quote_fingerprint text;
  v_description text:='Server-authoritative assisted rental';
begin
  if p_business_id is null or p_request_key is null or p_items is null or p_quote is null then
    raise exception 'Booking request is missing.' using errcode='22023';
  end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_typeof(p_quote)<>'object' then
    raise exception 'Booking request is invalid.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||p_request_key::text,0));
  v_quote_fingerprint:=nullif(p_quote->>'quoteFingerprint','');
  if v_quote_fingerprint is null then raise exception 'A confirmed authoritative quote is required.' using errcode='22023'; end if;

  select b.id,b.booking_number,b.assisted_pricing_snapshot into v_created
    from public.bookings b where b.business_id=p_business_id and b.assisted_request_key=p_request_key;
  if found then
    if v_created.assisted_pricing_snapshot->>'quoteFingerprint' is distinct from v_quote_fingerprint then
      raise exception 'This request already created a booking with a different quote.' using errcode='23505';
    end if;
    return query select v_created.id,v_created.booking_number; return;
  end if;

  begin
    v_start_date:=(p_quote->'schedule'->>'eventDate')::date;
    v_end_date:=(p_quote->'schedule'->>'pickupDate')::date;
    v_start_time:=(p_quote->'schedule'->>'eventStartTime')::time;
    v_end_time:=(p_quote->'schedule'->>'pickupTime')::time;
    v_subtotal:=(p_quote->>'subtotalCents')::bigint;
    v_discount:=(p_quote->>'discountCents')::bigint;
    v_delivery:=(p_quote->>'deliveryFeeCents')::bigint;
    v_tax:=(p_quote->>'taxCents')::bigint;
    v_total:=(p_quote->>'totalCents')::bigint;
    v_deposit:=(p_quote->>'depositCents')::bigint;
  exception when others then raise exception 'Booking quote is invalid.' using errcode='22023'; end;
  v_balance:=v_total-v_deposit;
  if v_end_date<v_start_date or v_end_date=v_start_date and v_end_time<=v_start_time
    or v_subtotal<0 or v_discount<0 or v_delivery<0 or v_tax<0 or v_total<0
    or v_deposit<0 or v_deposit>v_total or v_total<>v_subtotal-v_discount+v_delivery+v_tax then
    raise exception 'Booking quote amounts or schedule are invalid.' using errcode='22023';
  end if;
  if coalesce(p_quote->'addons','[]'::jsonb) is null or jsonb_typeof(coalesce(p_quote->'addons','[]'::jsonb))<>'array' then
    raise exception 'Booking add-ons are invalid.' using errcode='22023';
  end if;

  -- This canonical function owns inventory row locks, shared-resource capacity,
  -- reservation conflict checks, and rollback if any later v2 statement fails.
  select * into v_created from public.create_public_booking_quantities_timed(
    p_items,v_start_date,v_end_date,
    p_quote->'customer'->>'firstName',p_quote->'customer'->>'lastName',p_quote->'customer'->>'email',p_quote->'customer'->>'phone',
    v_start_time,v_end_time,p_quote->'deliveryAddress'->>'address',p_quote->'deliveryAddress'->>'city',p_quote->'deliveryAddress'->>'zip',
    coalesce(p_quote->>'notes',v_description)
  );

  update public.bookings set
    subtotal_cents=v_subtotal,discount_cents=v_discount,delivery_fee_cents=v_delivery,tax_cents=v_tax,total_cents=v_total,
    deposit_cents=v_deposit,balance_due_cents=v_balance,assisted_request_key=p_request_key,
    tax_snapshot=coalesce(p_quote->'taxSnapshot',tax_snapshot),discount_snapshot=coalesce(p_quote->'discountSnapshot',discount_snapshot),
    taxable_subtotal_cents=coalesce((p_quote->>'taxableSubtotalCents')::bigint,taxable_subtotal_cents),
    delivery_distance_miles=case when p_quote ? 'deliveryDistanceMiles' then (p_quote->>'deliveryDistanceMiles')::numeric else delivery_distance_miles end,
    delivery_rule_snapshot=coalesce(p_quote->'deliveryRuleSnapshot',delivery_rule_snapshot),
    delivery_origin_snapshot=coalesce(p_quote->'deliveryOriginSnapshot',delivery_origin_snapshot),
    delivery_destination_snapshot=coalesce(p_quote->'deliveryDestinationSnapshot',delivery_destination_snapshot),
    delivery_inside_service_area=case when p_quote ? 'deliveryInsideServiceArea' then (p_quote->>'deliveryInsideServiceArea')::boolean else delivery_inside_service_area end,
    delivery_calculated_at=case when p_quote ? 'deliveryCalculatedAt' then (p_quote->>'deliveryCalculatedAt')::timestamptz else delivery_calculated_at end,
    delivery_provider=nullif(p_quote->>'deliveryProvider',''),delivery_provider_metadata=coalesce(p_quote->'deliveryProviderMetadata',delivery_provider_metadata),
    assisted_pricing_snapshot=jsonb_build_object('version',2,'source','server_authoritative','quoteFingerprint',v_quote_fingerprint,'quoteConfirmedAt',coalesce(p_quote->>'quoteConfirmedAt',now()::text),'schedule',p_quote->'schedule','subtotalCents',v_subtotal,'discountCents',v_discount,'deliveryCents',v_delivery,'taxCents',v_tax,'totalCents',v_total,'depositCents',v_deposit,'addons',coalesce(p_quote->'addons','[]'::jsonb))
    where id=v_created.booking_id and business_id=p_business_id;

  -- The quote service has already checked eligibility. Recheck tenant ownership,
  -- visibility, activity, and quantities inside this transaction before saving.
  for v_addon in
    select c.*, (entry->>'quantity')::integer quantity, entry->>'taxCents' tax_cents
      from jsonb_array_elements(coalesce(p_quote->'addons','[]'::jsonb)) entry
      join public.job_addon_catalog c on c.id=(entry->>'catalogId')::uuid and c.business_id=p_business_id
      where c.is_active and c.customer_visible and c.visibility='public_future'
  loop
    if v_addon.quantity is null or v_addon.quantity<1 or v_addon.quantity>coalesce(v_addon.max_customer_quantity,10000) then
      raise exception 'One or more selected add-ons are unavailable.' using errcode='22023';
    end if;
    insert into public.job_addons(business_id,booking_id,catalog_id,origin,name_snapshot,description_snapshot,quantity,unit_price_cents,is_taxable,tax_rate_basis_points,subtotal_cents,tax_cents,total_cents)
      values(p_business_id,v_created.booking_id,v_addon.id,'admin',v_addon.name,v_addon.description,v_addon.quantity,v_addon.default_unit_price_cents,v_addon.is_taxable,0,v_addon.quantity*v_addon.default_unit_price_cents,coalesce(v_addon.tax_cents::bigint,0),v_addon.quantity*v_addon.default_unit_price_cents+coalesce(v_addon.tax_cents::bigint,0)) returning id into v_addon_id;
    insert into public.booking_charge_lines(business_id,booking_id,job_addon_id,line_type,name_snapshot,description_snapshot,quantity,unit_price_cents,subtotal_cents,tax_cents,total_cents)
      values(p_business_id,v_created.booking_id,v_addon_id,'job_addon',v_addon.name,v_addon.description,v_addon.quantity,v_addon.default_unit_price_cents,v_addon.quantity*v_addon.default_unit_price_cents,coalesce(v_addon.tax_cents::bigint,0),v_addon.quantity*v_addon.default_unit_price_cents+coalesce(v_addon.tax_cents::bigint,0));
  end loop;
  if (select count(*) from jsonb_array_elements(coalesce(p_quote->'addons','[]'::jsonb)))<>(select count(*) from public.job_addons where booking_id=v_created.booking_id) then
    raise exception 'One or more selected add-ons are unavailable.' using errcode='22023';
  end if;
  return query select v_created.booking_id,v_created.booking_number;
end;$$;

revoke all on function public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
