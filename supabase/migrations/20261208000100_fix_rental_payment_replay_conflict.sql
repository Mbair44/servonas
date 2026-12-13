-- #99 corrective migration: narrow concurrent payment replay handling.
-- Forward-only; historical payment rows and aggregates are never rewritten.
begin;

create or replace function public.record_rental_stripe_payment(
  p_business_id uuid, p_booking_id uuid, p_customer_id uuid, p_job_id uuid,
  p_invoice_id uuid, p_connected_account_id text, p_payment_intent_id text,
  p_checkout_session_id text, p_charge_id text, p_amount_cents bigint,
  p_processing_fee_cents bigint, p_platform_fee_cents bigint, p_net_amount_cents bigint,
  p_currency text, p_payment_method_type text, p_occurred_at timestamptz,
  p_payment_purpose text, p_idempotency_key text
) returns uuid
language plpgsql security definer set search_path=public as $$
declare
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
  v_inserted boolean := false;
  v_customer_id uuid;
  v_job_id uuid;
  v_idempotency_key text;
begin
  if p_business_id is null or p_booking_id is null or p_payment_intent_id is null or p_amount_cents <= 0 then
    raise exception 'Complete rental payment identity is required' using errcode='22023';
  end if;
  select * into v_booking from public.bookings
   where id=p_booking_id and business_id=p_business_id for update;
  if not found then raise exception 'Rental booking tenant mismatch' using errcode='P0002'; end if;
  if v_booking.customer_id is distinct from p_customer_id and p_customer_id is not null then
    raise exception 'Rental payment customer mismatch' using errcode='42501';
  end if;
  v_customer_id := coalesce(p_customer_id,v_booking.customer_id);
  v_job_id := coalesce(p_job_id,v_booking.job_id);
  v_idempotency_key := coalesce(p_idempotency_key,'rental:'||p_connected_account_id||':'||p_payment_intent_id);

  select * into v_payment from public.payments
   where business_id=p_business_id and provider='stripe'
     and provider_account_id=p_connected_account_id
     and provider_payment_intent_id=p_payment_intent_id for update;
  if not found then
    insert into public.payments(
      business_id,customer_id,booking_id,job_id,invoice_id,provider,provider_account_id,
      provider_payment_intent_id,provider_checkout_session_id,provider_charge_id,
      amount_cents,status,idempotency_key,payment_method_type,currency,processing_fee_cents,
      platform_fee_cents,net_amount_cents,paid_at,payment_purpose
    ) values (
      p_business_id,v_customer_id,p_booking_id,v_job_id,p_invoice_id,'stripe',p_connected_account_id,
      p_payment_intent_id,p_checkout_session_id,p_charge_id,p_amount_cents,'succeeded',v_idempotency_key,
      coalesce(p_payment_method_type,'card'),upper(coalesce(p_currency,'USD')),p_processing_fee_cents,
      p_platform_fee_cents,p_net_amount_cents,p_occurred_at,p_payment_purpose
    )
    on conflict (business_id,booking_id,provider_payment_intent_id)
      where provider='stripe' and booking_id is not null and provider_payment_intent_id is not null
    do nothing returning * into v_payment;
    v_inserted := found;
  end if;
  if not v_inserted and v_payment.id is null then
    select * into v_payment from public.payments
     where business_id=p_business_id and provider='stripe'
       and provider_account_id=p_connected_account_id
       and provider_payment_intent_id=p_payment_intent_id for update;
    if not found then raise exception 'Conflicting Stripe payment identity' using errcode='22023'; end if;
  end if;
  if v_payment.business_id is distinct from p_business_id
     or v_payment.booking_id is distinct from p_booking_id
     or v_payment.customer_id is distinct from v_customer_id
     or v_payment.job_id is distinct from v_job_id
     or v_payment.invoice_id is distinct from p_invoice_id
     or v_payment.provider is distinct from 'stripe'
     or v_payment.provider_account_id is distinct from p_connected_account_id
     or v_payment.provider_payment_intent_id is distinct from p_payment_intent_id
     or v_payment.provider_checkout_session_id is distinct from p_checkout_session_id
     or v_payment.provider_charge_id is distinct from p_charge_id
     or v_payment.amount_cents is distinct from p_amount_cents
     or v_payment.status is distinct from 'succeeded'
     or v_payment.payment_method_type is distinct from coalesce(p_payment_method_type,'card')
     or v_payment.currency is distinct from upper(coalesce(p_currency,'USD'))
     or v_payment.processing_fee_cents is distinct from p_processing_fee_cents
     or v_payment.platform_fee_cents is distinct from p_platform_fee_cents
     or v_payment.net_amount_cents is distinct from p_net_amount_cents
     or v_payment.payment_purpose is distinct from p_payment_purpose
     or v_payment.idempotency_key is distinct from v_idempotency_key then
    raise exception 'Conflicting Stripe payment replay' using errcode='22023';
  end if;
  return v_payment.id;
end; $$;

revoke all on function public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,bigint,bigint,bigint,text,text,timestamptz,text,text) from public;
grant execute on function public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,bigint,bigint,bigint,text,text,timestamptz,text,text) to service_role;
commit;
