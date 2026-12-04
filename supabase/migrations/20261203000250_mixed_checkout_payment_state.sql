begin;

-- Coordination state only. Stripe transactions and fees still belong to the
-- existing payment allocation and platform fee ledgers.
create table public.mixed_checkout_payment_state (
 booking_id uuid primary key references public.bookings(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete cascade,
 request_id uuid not null,
 accepted_quote jsonb not null,
 quote_fingerprint text not null,
 account_id text,
 stripe_key text not null unique,
 status text not null check(status in ('ready','invoice_later','submitted','session_attached','paid_review','terminal_review')),
 created_at timestamptz not null default clock_timestamp(),
 session_parameters jsonb,
 submitted_at timestamptz,
 session_id text unique,
 unique(business_id,request_id)
);
alter table public.mixed_checkout_payment_state enable row level security;
revoke all on public.mixed_checkout_payment_state from public,anon,authenticated,service_role;
grant select on public.mixed_checkout_payment_state to service_role;

create function public.accept_mixed_checkout_quote(p_business uuid,p_request uuid,p_window jsonb,p_quote jsonb,p_account text)
returns public.mixed_checkout_payment_state language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 saved public.mixed_checkout_payment_state;
 reserved record;
 fingerprint text;
 direct jsonb; packages jsonb;
 subtotal bigint; tax bigint; discount bigint; delivery bigint; total bigint; deposit bigint; balance bigint;
begin
 if p_business is null or p_request is null or jsonb_typeof(p_quote->'lines') is distinct from 'array'
   or p_quote->>'currency' is distinct from 'USD' or p_quote->>'businessId' is distinct from p_business::text
   or p_quote#>>'{schedule,eventDate}' is distinct from p_window->>'rentalDate'
   or p_quote#>>'{schedule,pickupDate}' is distinct from p_window->>'rentalEndDate'
   or p_quote#>>'{schedule,eventStartTime}' is distinct from p_window->>'startTime'
   or p_quote#>>'{schedule,pickupTime}' is distinct from p_window->>'endTime' then
  raise exception 'Accepted checkout quote does not match this rental.' using errcode='22023';
 end if;
 -- The accepted provider snapshot is retained verbatim. Provider response
 -- identifiers and timing can vary when a server reconstructs the same quote.
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_business,p_window,
  (p_quote-'snapshot'),p_quote#>'{snapshot,settings}',p_quote#>'{snapshot,customerExempt}',
  (select jsonb_agg(line-'providerDetails' order by ordinal)
   from jsonb_array_elements(p_quote#>'{snapshot,lines}') with ordinality as x(line,ordinal)),p_account)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||':mixed:'||p_request::text,0));
 select * into saved from public.mixed_checkout_payment_state s where s.business_id=p_business and s.request_id=p_request;
 if found then
  if saved.quote_fingerprint<>fingerprint then raise exception 'This request already has a different accepted quote.' using errcode='40001'; end if;
  return saved;
 end if;
 if exists(select 1 from public.mixed_package_reservation_requests r where r.business_id=p_business and r.request_id=p_request) then
  raise exception 'An earlier reservation requires reconciliation before it can be paid.' using errcode='40001';
 end if;
 subtotal:=(p_quote->>'subtotalCents')::bigint; tax:=(p_quote->>'taxCents')::bigint;
 discount:=(p_quote->>'discountCents')::bigint; delivery:=(p_quote->>'deliveryFeeCents')::bigint;
 total:=(p_quote->>'totalCents')::bigint; deposit:=(p_quote->>'depositCents')::bigint; balance:=(p_quote->>'remainingBalanceCents')::bigint;
 if not coalesce(least(subtotal,tax,discount,delivery,total,deposit,balance)>=0
  and tax<=total and discount<=subtotal+delivery and deposit+balance=total
  and total=subtotal+delivery-discount+case when p_quote#>>'{snapshot,settings,displayMode}'='inclusive' then 0 else tax end
  and (deposit=0 or (p_account is not null and p_account ~ '^acct_[A-Za-z0-9]+$'
    and (p_quote#>>'{paymentAllocation,expectedPaymentCents}')::bigint=deposit
    and p_quote#>>'{paymentAllocation,currency}'='USD'
    and p_quote#>>'{paymentAllocation,flow}'='public_rental_checkout'
    and p_quote#>>'{paymentAllocation,taxSplitStatus}'='available'
    and (p_quote#>>'{paymentAllocation,eligibleTaxCents}')::bigint=round(deposit::numeric*tax/nullif(total,0))
    and (p_quote#>>'{paymentAllocation,eligibleChargeCents}')::bigint=deposit-round(deposit::numeric*tax/nullif(total,0)))),false)
  or subtotal is null or tax is null or discount is null or delivery is null
  or total is null or deposit is null or balance is null then
  raise exception 'Accepted checkout amounts do not reconcile.' using errcode='22023';
 end if;
 -- Accessory charges and promotions still need atomic charge-line and
 -- redemption persistence. Refuse them until that boundary is implemented.
 if p_quote->>'discount' is not null or discount<>0 or exists(
  select 1 from jsonb_array_elements(p_quote->'lines') x
  where coalesce(x->>'kind','') not in ('rental','package')
    or not coalesce((x->>'quantity')::int>0 and (x->>'unitPriceCents')::int>=0,false)
 ) then raise exception 'Discounted and accessory mixed reservations are not yet supported.' using errcode='22023'; end if;
 if subtotal is distinct from (select sum((x->>'quantity')::bigint*(x->>'unitPriceCents')::bigint) from jsonb_array_elements(p_quote->'lines') x)
  or jsonb_typeof(p_quote#>'{snapshot,lines}') is distinct from 'array'
  or tax is distinct from (select sum((x->>'taxCents')::bigint) from jsonb_array_elements(p_quote#>'{snapshot,lines}') x) then
   raise exception 'Accepted line totals do not reconcile.' using errcode='22023';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',x->>'id','quantity',x->'quantity','unitPriceCents',x->'unitPriceCents') order by x->>'id'),'[]')
 into direct from jsonb_array_elements(p_quote->'lines') x where x->>'kind'='rental';
 select coalesce(jsonb_agg(jsonb_build_object('id',x->>'id','quantity',x->'quantity','revision',x->>'revision','unitPriceCents',x->'unitPriceCents') order by x->>'id'),'[]')
 into packages from jsonb_array_elements(p_quote->'lines') x where x->>'kind'='package';
 select * into strict reserved from public.reserve_mixed_package_booking(p_business,p_request,p_window,direct,packages);
 update public.bookings set subtotal_cents=subtotal,tax_cents=tax,discount_cents=discount,delivery_fee_cents=delivery,
  total_cents=total,deposit_cents=deposit,balance_due_cents=balance,tax_snapshot=p_quote->'snapshot'
  where id=reserved.booking_id and business_id=p_business and status='pending_payment';
 if not found then raise exception 'Reservation is no longer payable.' using errcode='40001'; end if;
 insert into public.mixed_checkout_payment_state(booking_id,business_id,request_id,accepted_quote,quote_fingerprint,account_id,stripe_key,status)
 values(reserved.booking_id,p_business,p_request,p_quote,fingerprint,p_account,'mixed-rental-checkout:'||reserved.booking_id,
  case when deposit=0 then 'invoice_later' else 'ready' end) returning * into saved;
 return saved;
end;
$$;

create function public.freeze_mixed_checkout_session(p_business uuid,p_booking uuid,p_parameters jsonb)
returns public.mixed_checkout_payment_state language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.mixed_checkout_payment_state;
begin
 select * into strict s from public.mixed_checkout_payment_state t where t.business_id=p_business and t.booking_id=p_booking for update;
 if s.session_parameters is not null then return s; end if;
 if s.status<>'ready' or (p_parameters#>>'{line_items,0,price_data,unit_amount}')::bigint is distinct from (s.accepted_quote->>'depositCents')::bigint
  or p_parameters#>>'{line_items,0,price_data,currency}' is distinct from 'usd' or
  p_parameters#>>'{metadata,mixed_quote_fingerprint}' is distinct from s.quote_fingerprint
  or p_parameters#>>'{metadata,mixed_booking_id}' is distinct from s.booking_id::text
  or p_parameters#>>'{metadata,business_id}' is distinct from s.business_id::text
  or jsonb_array_length(p_parameters->'line_items') is distinct from 1
  or p_parameters#>>'{line_items,0,quantity}' is distinct from '1' then
  raise exception 'Session does not match accepted quote.' using errcode='22023';
 end if;
 update public.mixed_checkout_payment_state set session_parameters=p_parameters,submitted_at=clock_timestamp(),status='submitted'
 where booking_id=p_booking returning * into s;
 return s;
end;
$$;

create function public.attach_mixed_checkout_session(p_business uuid,p_booking uuid,p_session text,p_outcome text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.mixed_checkout_payment_state;
begin
 select * into strict s from public.mixed_checkout_payment_state t where t.business_id=p_business and t.booking_id=p_booking for update;
 if p_session is null or p_session !~ '^cs_[A-Za-z0-9_]+$' or p_outcome is null or p_outcome not in ('session_attached','paid_review','terminal_review') or
  (s.session_id is not null and s.session_id<>p_session) or s.submitted_at is null then
  raise exception 'Session does not match the payment attempt.' using errcode='22023';
 end if;
 if s.status='paid_review' or (s.status='terminal_review' and p_outcome='session_attached') then return; end if;
 update public.mixed_checkout_payment_state set session_id=p_session,status=p_outcome where booking_id=p_booking;

end;
$$;

revoke all on function public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text),
 public.freeze_mixed_checkout_session(uuid,uuid,jsonb),public.attach_mixed_checkout_session(uuid,uuid,text,text)
 from public,anon,authenticated;
grant execute on function public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text),
 public.freeze_mixed_checkout_session(uuid,uuid,jsonb),public.attach_mixed_checkout_session(uuid,uuid,text,text)
 to service_role;
notify pgrst,'reload schema';
commit;
