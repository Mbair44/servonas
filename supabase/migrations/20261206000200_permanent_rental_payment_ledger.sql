-- #99 Phase 1: every successful rental charge has one canonical payment row.
-- This is deliberately additive.  It does not backfill or rewrite historical rows.
begin;

create unique index if not exists payments_booking_intent_unique
  on public.payments(business_id, booking_id, provider_payment_intent_id)
  where provider='stripe' and booking_id is not null and provider_payment_intent_id is not null;

create or replace function public.record_rental_stripe_payment(
  p_business_id uuid, p_booking_id uuid, p_customer_id uuid, p_job_id uuid,
  p_invoice_id uuid, p_connected_account_id text, p_payment_intent_id text,
  p_checkout_session_id text, p_charge_id text, p_amount_cents bigint,
  p_currency text, p_payment_method_type text, p_occurred_at timestamptz,
  p_payment_purpose text, p_idempotency_key text
) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_payment public.payments%rowtype; v_booking public.bookings%rowtype; v_created boolean:=false;
begin
  if p_business_id is null or p_booking_id is null or p_payment_intent_id is null or p_amount_cents <= 0 then
    raise exception 'Complete rental payment identity is required' using errcode='22023';
  end if;
  select * into v_booking from public.bookings where id=p_booking_id and business_id=p_business_id for update;
  if not found then raise exception 'Rental booking tenant mismatch' using errcode='P0002'; end if;
  if v_booking.customer_id is distinct from p_customer_id and p_customer_id is not null then
    raise exception 'Rental payment customer mismatch' using errcode='42501';
  end if;

  select * into v_payment from public.payments
   where business_id=p_business_id and provider='stripe'
     and provider_account_id=p_connected_account_id and provider_payment_intent_id=p_payment_intent_id
   for update;
  if found then
    if v_payment.booking_id is distinct from p_booking_id or v_payment.amount_cents<>p_amount_cents then
      raise exception 'Conflicting Stripe payment replay' using errcode='22023';
    end if;
  else
    insert into public.payments(
      business_id,customer_id,booking_id,job_id,invoice_id,provider,provider_account_id,
      provider_payment_intent_id,provider_checkout_session_id,provider_charge_id,
      amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents,
      paid_at,payment_purpose
    ) values (
      p_business_id,coalesce(p_customer_id,v_booking.customer_id),p_booking_id,p_job_id,p_invoice_id,
      'stripe',p_connected_account_id,p_payment_intent_id,p_checkout_session_id,p_charge_id,
      p_amount_cents,'succeeded',coalesce(p_idempotency_key,'rental:'||p_connected_account_id||':'||p_payment_intent_id),
      coalesce(p_payment_method_type,'card'),upper(coalesce(p_currency,'USD')),p_amount_cents,p_occurred_at,p_payment_purpose
    ) returning * into v_payment;
    v_created:=true;
  end if;

  -- Never replace existing aggregates with an inferred historical value.  For a
  -- current Stripe payment, advance only by the idempotent ledger row amount.
  if v_created then
    update public.bookings set
      amount_paid_cents=coalesce(amount_paid_cents,0)+p_amount_cents,
      balance_due_cents=greatest(0,total_cents-(coalesce(amount_paid_cents,0)+p_amount_cents))
    where id=p_booking_id and business_id=p_business_id;
  end if;
  return v_payment.id;
exception when unique_violation then
  select id into v_payment from public.payments where business_id=p_business_id and provider='stripe' and provider_payment_intent_id=p_payment_intent_id;
  if v_payment.id is null then raise; end if;
  return v_payment.id;
end; $$;

revoke all on function public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,text,text,timestamptz,text,text) from public;
grant execute on function public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,text,text,timestamptz,text,text) to service_role;
commit;
