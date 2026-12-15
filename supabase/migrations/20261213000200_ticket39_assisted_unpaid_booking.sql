begin;

-- Forward-only create-only assisted booking. The established assisted RPCs own
-- inventory locks, tenant checks, financial snapshots and idempotency. This
-- wrapper records the entire price as unpaid in the same database transaction.
create function public.create_assisted_unpaid_booking_v1(
  p_business_id uuid,
  p_request_key uuid,
  p_items jsonb,
  p_details jsonb,
  p_bundle_id uuid,
  p_line_allocations jsonb,
  p_bundle_snapshot jsonb,
  p_selection_snapshot jsonb,
  p_package_price_cents integer,
  p_creation_mode text,
  p_mobile_quote jsonb
) returns table(booking_id uuid, booking_number bigint)
language plpgsql security definer set search_path=public as $$
declare
  v_created record;
  v_existing record;
  v_updated uuid;
  v_was_existing boolean := false;
begin
  if p_business_id is null or p_request_key is null or jsonb_typeof(p_details)<>'object'
     or p_creation_mode is null or p_creation_mode not in ('create_only','payment_link') then
    raise exception 'Assisted booking request is invalid.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||p_request_key::text,0));
  select b.id,b.assisted_pricing_snapshot into v_existing
    from public.bookings b
    where b.business_id=p_business_id and b.assisted_request_key=p_request_key
    for update;
  v_was_existing := found;
  if found and coalesce(v_existing.assisted_pricing_snapshot->>'creationMode','payment_link') is distinct from p_creation_mode then
    raise exception 'This request already created a booking with another payment action.' using errcode='23505';
  end if;

  if p_bundle_id is null then
    if p_mobile_quote is null then
      select * into v_created from public.create_assisted_rental_booking(
        p_business_id,p_request_key,p_items,p_details);
    else
      select * into v_created from public.create_assisted_rental_booking_v2(
        p_business_id,p_request_key,p_items,p_mobile_quote);
    end if;
  else
    if p_package_price_cents is null or p_line_allocations is null or p_bundle_snapshot is null or p_selection_snapshot is null then
      raise exception 'Assisted package request is incomplete.' using errcode='22023';
    end if;
    select * into v_created from public.create_assisted_bundle_booking_v1(
      p_business_id,p_request_key,p_items,p_details,p_bundle_id,p_line_allocations,
      p_bundle_snapshot,p_selection_snapshot,p_package_price_cents,0,0,p_package_price_cents);
  end if;
  if v_created.booking_id is null then
    raise exception 'Assisted booking was not created.' using errcode='P0001';
  end if;
  if v_was_existing or p_creation_mode='payment_link' then
    return query select v_created.booking_id,v_created.booking_number;
    return;
  end if;

  update public.bookings b set
    balance_due_cents=b.total_cents,
    payment_request_expires_at=null,
    payment_request_never_expires=true,
    balance_charge_scheduled_for=null,
    final_payment_authorized_at=null,
    assisted_pricing_snapshot=coalesce(b.assisted_pricing_snapshot,'{}'::jsonb)
      ||jsonb_build_object('creationMode','create_only','collectedCents',0,'unpaidBalanceCents',b.total_cents)
    where b.id=v_created.booking_id and b.business_id=p_business_id
      and coalesce(b.amount_paid_cents,0)=0 and b.stripe_checkout_session_id is null
    returning b.id into v_updated;
  if v_updated is null then
    raise exception 'The booking already has a payment; it cannot be created unpaid.' using errcode='23514';
  end if;
  return query select v_created.booking_id,v_created.booking_number;
end;$$;
revoke all on function public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
