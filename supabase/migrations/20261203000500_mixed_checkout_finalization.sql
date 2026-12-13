begin;

alter table public.mixed_checkout_payment_state
 drop constraint mixed_checkout_payment_state_status_check,
 add constraint mixed_checkout_payment_state_status_check check(status in
 ('ready','invoice_later','submitted','session_attached','paid_review','terminal_review',
  'finalized','released','refund_required','refunded')),
 add column reservation_snapshot jsonb,
 add column payment_id uuid references public.payments(id) on delete restrict,
 add column resolution_reason text,
 add column fulfillment_status text check(fulfillment_status in ('pending','running','failed','complete')),
 add column fulfillment_claim uuid,
 add column fulfillment_retry_at timestamptz,
 add column next_reconcile_at timestamptz;

create function public.mixed_checkout_reservation_snapshot(p_business uuid,p_booking uuid)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
 select jsonb_agg(jsonb_build_array(r.booking_item_id,r.listing_inventory_item_id,r.resource_inventory_item_id,
   r.quantity,extract(epoch from r.rental_starts_at),extract(epoch from r.rental_ends_at))
   order by r.booking_item_id,r.listing_inventory_item_id,r.resource_inventory_item_id)
 from public.booking_inventory_reservations r
 where r.business_id=p_business and r.booking_id=p_booking;
$$;
revoke all on function public.mixed_checkout_reservation_snapshot(uuid,uuid) from public,anon,authenticated,service_role;

create function public.capture_mixed_checkout_reservation_snapshot()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 new.reservation_snapshot:=public.mixed_checkout_reservation_snapshot(new.business_id,new.booking_id);
 if new.reservation_snapshot is null then
  raise exception 'A mixed checkout requires physical reservations.' using errcode='55000';
 end if;
 return new;
end;
$$;
revoke all on function public.capture_mixed_checkout_reservation_snapshot() from public,anon,authenticated,service_role;
create trigger mixed_checkout_capture_reservations before insert on public.mixed_checkout_payment_state
for each row execute function public.capture_mixed_checkout_reservation_snapshot();

-- Reuse the canonical allocator's resource lock ordering, buffered overlap
-- and existing capacity. The captured commitment verifies every listing row
-- and multiplier even if someone later changes the catalog mapping.
create function public.mixed_checkout_inventory_is_valid(p_booking public.bookings,p_snapshot jsonb)
returns boolean language plpgsql set search_path=pg_catalog,public as $$
declare resource record; buffer interval; zone text;
begin
 if p_booking.status<>'pending_payment' or p_snapshot is null or p_booking.rental_ends_at<=clock_timestamp()
   or p_booking.rental_starts_at is null or p_booking.rental_ends_at is null then return false; end if;
 for resource in select distinct (row->>2)::uuid as id from jsonb_array_elements(p_snapshot) row order by id loop
  perform pg_advisory_xact_lock(hashtextextended(resource.id::text,0));
 end loop;
 if public.mixed_checkout_reservation_snapshot(p_booking.business_id,p_booking.id) is distinct from p_snapshot then return false; end if;
 if exists(select 1 from jsonb_array_elements(p_snapshot) r
   left join public.booking_items i on i.id=(r->>0)::uuid and i.booking_id=p_booking.id
     and i.inventory_item_id=(r->>1)::uuid and i.status='pending_payment'
   where i.id is null or (r->>4)::numeric<>extract(epoch from p_booking.rental_starts_at)
    or (r->>5)::numeric<>extract(epoch from p_booking.rental_ends_at)) then return false; end if;
 select make_interval(mins=>coalesce(buffer_minutes,60)),coalesce(timezone,'America/Phoenix')
 into buffer,zone from public.booking_settings where business_id=p_booking.business_id;
 if not found then return false; end if;
 return not exists(
  select 1 from (select distinct (r->>2)::uuid as id from jsonb_array_elements(p_snapshot) r) required
  left join public.inventory_items i on i.id=required.id and i.business_id=p_booking.business_id and i.active
  where i.id is null or i.stock_quantity<(
    select coalesce(sum(r.quantity),0) from public.booking_inventory_reservations r
    join public.bookings b on b.id=r.booking_id and b.business_id=p_booking.business_id
    where r.resource_inventory_item_id=required.id and b.status in ('pending_payment','paid','confirmed')
       and r.rental_starts_at<p_booking.rental_ends_at+buffer and r.rental_ends_at+buffer>p_booking.rental_starts_at
  ) or exists(select from public.blocked_dates d where d.inventory_item_id=required.id
    and d.blocked_date between (p_booking.rental_starts_at at time zone zone)::date
      and (p_booking.rental_ends_at at time zone zone)::date)
  or exists(select from public.booking_amendment_inventory_holds h join public.booking_amendments a
    on a.id=h.amendment_id and a.business_id=p_booking.business_id
    where h.business_id=p_booking.business_id and h.resource_inventory_item_id=required.id
      and a.status in ('pending_payment','payment_processing') and a.expires_at>clock_timestamp()
      and h.rental_starts_at<p_booking.rental_ends_at+buffer and h.rental_ends_at+buffer>p_booking.rental_starts_at)
 );
end;
$$;
revoke all on function public.mixed_checkout_inventory_is_valid(public.bookings,jsonb) from public,anon,authenticated,service_role;

create function public.finalize_mixed_checkout(p_business uuid,p_booking uuid,p_fingerprint text,p_evidence jsonb)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.bookings; s public.mixed_checkout_payment_state; a public.platform_payment_allocations;
 fee public.platform_fee_reservations; allocation jsonb; deposit bigint; received bigint:=0;
 captured_fee integer:=0; fee_id uuid; payment uuid; inventory_valid boolean; fee_needs_review boolean:=false;
 begin
 select * into strict b from public.bookings where id=p_booking and business_id=p_business for update;
 select * into strict s from public.mixed_checkout_payment_state where booking_id=p_booking and business_id=p_business for update;
 if s.quote_fingerprint is distinct from p_fingerprint then raise exception 'Accepted quote identity does not match.' using errcode='22023'; end if;
 deposit:=(s.accepted_quote->>'depositCents')::bigint;
 if p_evidence is null then
  if s.status='finalized' and s.payment_id is null then return s.status; end if;
  if s.status<>'invoice_later' or deposit is distinct from 0::bigint or not exists(select from public.booking_settings
    where business_id=p_business and rental_deposit_percent=0)
   then raise exception 'Invoice later is unavailable for this booking.' using errcode='55000'; end if;
 else
  if s.status not in ('submitted','session_attached','paid_review','terminal_review','released','refund_required','finalized','refunded')
    or s.account_id is null or s.account_id is distinct from p_evidence->>'account'
    or (s.session_id is not null and s.session_id is distinct from p_evidence->>'session')
    or s.submitted_at is null or deposit<=0 or deposit is distinct from (p_evidence->>'amount')::bigint
    or s.accepted_quote->>'currency' is distinct from p_evidence->>'currency'
    or not coalesce(p_evidence->>'session' ~ '^cs_[A-Za-z0-9_]+$' and p_evidence->>'intent' ~ '^pi_[A-Za-z0-9_]+$'
      and p_evidence->>'charge' ~ '^ch_[A-Za-z0-9_]+$',false)
   then raise exception 'Verified payment does not match this attempt.' using errcode='22023'; end if;
  if s.payment_id is not null then
   if not exists(select from public.payments p where p.id=s.payment_id and p.booking_id=p_booking
      and p.business_id=p_business and p.provider_payment_intent_id=p_evidence->>'intent'
      and p.provider_charge_id=p_evidence->>'charge') then raise exception 'Conflicting payment replay.' using errcode='22023'; end if;
   return s.status;
  end if;
  if not exists(select from public.business_payment_accounts where business_id=p_business and provider='stripe' and provider_account_id=s.account_id)
   then raise exception 'Connected account is unavailable for this booking.' using errcode='55000'; end if;
  received:=deposit;
  captured_fee:=coalesce((s.session_parameters#>>'{payment_intent_data,application_fee_amount}')::integer,0);
  if captured_fee is distinct from (p_evidence->>'feeAmount')::integer
   then raise exception 'Verified application fee does not match the attempt.' using errcode='55000'; end if;
  fee_id:=(s.session_parameters#>>'{metadata,servonas_fee_reservation_id}')::uuid;
  allocation:=s.accepted_quote->'paymentAllocation';
  select * into a from public.platform_payment_allocations where business_id=p_business and payment_key=s.stripe_key for update;
  if found then
   if a.charged_amount_cents is distinct from received or a.eligible_amount_cents is distinct from received
     or a.eligible_charge_cents is distinct from (allocation->>'eligibleChargeCents')::integer
     or a.eligible_tax_cents is distinct from (allocation->>'eligibleTaxCents')::integer
     or a.tax_split_status is distinct from allocation->>'taxSplitStatus' or a.currency is distinct from p_evidence->>'currency'
     or a.payment_flow<>'public_rental_checkout'
     or (a.reservation_id is not null and a.reservation_id is distinct from fee_id)
     or (a.provider_checkout_session_id is not null and a.provider_checkout_session_id is distinct from p_evidence->>'session')
     or (a.provider_payment_intent_id is not null and a.provider_payment_intent_id is distinct from p_evidence->>'intent')
     or (a.provider_charge_id is not null and a.provider_charge_id is distinct from p_evidence->>'charge')
    then raise exception 'Persisted payment allocation does not match the accepted quote.' using errcode='55000'; end if;
   update public.platform_payment_allocations set reservation_id=fee_id,provider_checkout_session_id=p_evidence->>'session',
    provider_payment_intent_id=p_evidence->>'intent',provider_charge_id=p_evidence->>'charge' where id=a.id;
  elsif fee_id is not null or s.session_parameters#>>'{metadata,mixed_allocation_id}' is not null then
   raise exception 'Payment allocation requires reconciliation.' using errcode='55000';
  end if;
  if fee_id is not null then
   select * into strict fee from public.platform_fee_reservations where id=fee_id and business_id=p_business for update;
   if fee.idempotency_key is distinct from s.stripe_key or fee.eligible_amount_cents is distinct from received
    or fee.reserved_fee_cents is distinct from captured_fee then
     raise exception 'Fee reservation does not match the accepted payment.' using errcode='55000';
   end if;
   if captured_fee>0 and fee.state='released' and s.status='released' then
    fee_needs_review:=true;
   elsif captured_fee>0 then
    perform public.finalize_platform_fee_reservation(fee_id,p_evidence->>'intent',p_evidence->>'charge',
     p_evidence->>'feeId',captured_fee,'stripe-capture:mixed:'||(p_evidence->>'intent'));
   else
    perform public.release_platform_fee_reservation(fee_id,'stripe-release:mixed-capped:'||p_booking,'fee_capped_at_zero');
   end if;
  elsif captured_fee<>0 then raise exception 'Payment has no eligible fee reservation.' using errcode='55000';
  end if;
  if coalesce(b.amount_paid_cents,0)<>0 then raise exception 'Booking already has recorded collections.' using errcode='55000'; end if;
  insert into public.payments(booking_id,business_id,customer_id,provider,provider_payment_id,
   provider_account_id,provider_payment_intent_id,provider_checkout_session_id,provider_charge_id,
   amount_cents,currency,status,payment_method_type,paid_at,idempotency_key,platform_fee_cents,net_amount_cents)
  values(p_booking,p_business,b.customer_id,'stripe',p_evidence->>'intent',s.account_id,p_evidence->>'intent',
    p_evidence->>'session',p_evidence->>'charge',received,p_evidence->>'currency','succeeded','card',
    clock_timestamp(),s.stripe_key,captured_fee,0) returning id into payment;
 end if;
 inventory_valid:=s.status<>'released' and coalesce(p_evidence->>'refundDetected','false')='false' and public.mixed_checkout_inventory_is_valid(b,s.reservation_snapshot);
 if not inventory_valid then
  if p_evidence is null then raise exception 'Inventory requires review before confirmation.' using errcode='55000'; end if;
  update public.mixed_checkout_payment_state set status='refund_required',payment_id=payment,
    session_id=p_evidence->>'session',resolution_reason=case when fee_needs_review then 'late_payment_fee_requires_reconciliation'
    when p_evidence->>'refundDetected'='true' then 'provider_refund_detected' else 'inventory_unavailable' end
   where booking_id=p_booking;
  return 'refund_required';
 end if;
 if b.total_cents is distinct from (s.accepted_quote->>'totalCents')::bigint or b.deposit_cents is distinct from deposit
   or b.tax_snapshot is distinct from s.accepted_quote->'snapshot' then
  raise exception 'Accepted booking amounts require reconciliation.' using errcode='55000';
 end if;
 update public.mixed_checkout_payment_state set status='finalized',payment_id=payment,
   session_id=coalesce(p_evidence->>'session',session_id),resolution_reason=null,
   fulfillment_status='pending',fulfillment_retry_at=clock_timestamp() where booking_id=p_booking;
 update public.bookings set status='confirmed',amount_paid_cents=received,balance_due_cents=total_cents-received,
   stripe_payment_intent_id=p_evidence->>'intent',paid_at=case when received>0 then clock_timestamp() end
 where id=p_booking and business_id=p_business;
 update public.booking_items set status='confirmed' where booking_id=p_booking and status='pending_payment';
 return 'finalized';
end;
$$;

-- Attach/replay may only change unresolved state. A late paid event goes
-- through finalization even if prior expiration was recorded.
create or replace function public.attach_mixed_checkout_session(p_business uuid,p_booking uuid,p_session text,p_outcome text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.mixed_checkout_payment_state;
begin
 select * into strict s from public.mixed_checkout_payment_state t where t.business_id=p_business and t.booking_id=p_booking for update;
 if p_session is null or p_session !~ '^cs_[A-Za-z0-9_]+$' or p_outcome is null
  or p_outcome not in ('session_attached','paid_review','terminal_review')
  or (s.session_id is not null and s.session_id<>p_session) or s.submitted_at is null then
  raise exception 'Session does not match the payment attempt.' using errcode='22023';
 end if;
 if s.status in ('finalized','released','refund_required','refunded','paid_review') or
     (s.status='terminal_review' and p_outcome='session_attached') then return; end if;
 update public.mixed_checkout_payment_state set session_id=p_session,status=p_outcome where booking_id=p_booking;
end;
$$;

create or replace function public.guard_mixed_booking_edits()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare attempt text;
begin
 select status into attempt from public.mixed_checkout_payment_state where booking_id=old.id and business_id=old.business_id;
 if found and (
  row(new.customer_id,new.event_start_time,new.event_end_time,new.rental_starts_at,new.rental_ends_at,
    new.delivery_address,new.delivery_city,new.delivery_state,new.delivery_zip,new.subtotal_cents,new.tax_cents,
    new.tax_snapshot,new.discount_cents,new.discount_snapshot,new.delivery_fee_cents,new.total_cents,new.deposit_cents)
   is distinct from row(old.customer_id,old.event_start_time,old.event_end_time,old.rental_starts_at,old.rental_ends_at,
    old.delivery_address,old.delivery_city,old.delivery_state,old.delivery_zip,old.subtotal_cents,old.tax_cents,
    old.tax_snapshot,old.discount_cents,old.discount_snapshot,old.delivery_fee_cents,old.total_cents,old.deposit_cents)
  or (new.status is distinct from old.status and (
    (new.status in ('canceled','cancelled','expired','refunded') and attempt not in ('released','refunded'))
    or (new.status in ('confirmed','paid') and attempt<>'finalized')
  ))
 ) then
  raise exception 'Mixed rental booking changes require review by the rental business.' using errcode='55000';
 end if;
 return new;
end;
$$;

create index mixed_checkout_reconciliation_due on public.mixed_checkout_payment_state(next_reconcile_at,created_at)
 where status in ('ready','submitted','session_attached','paid_review','terminal_review');
create index mixed_checkout_fulfillment_due on public.mixed_checkout_payment_state(fulfillment_retry_at)
 where status='finalized' and fulfillment_status<>'complete';

create function public.release_mixed_checkout(p_business uuid,p_booking uuid,p_reason text,p_session text,p_account text,p_actor uuid)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.bookings; s public.mixed_checkout_payment_state; release_status text; fee_id uuid;
begin
 select * into strict b from public.bookings where id=p_booking and business_id=p_business for update;
 select * into strict s from public.mixed_checkout_payment_state where booking_id=p_booking and business_id=p_business for update;
 if s.status in ('released','refunded') then return s.status; end if;
 if b.status<>'pending_payment' or s.payment_id is not null or s.status in ('finalized','paid_review','refund_required') then
  raise exception 'Payment must be resolved before this booking can be canceled.' using errcode='55000';
 end if;
 if p_reason='staff_cancelled' then
  if p_actor is null or s.status not in ('ready','invoice_later') or s.submitted_at is not null or p_session is not null then
   raise exception 'Only unsubmitted bookings can be canceled here.' using errcode='55000'; end if;
  release_status:='cancelled';
 elsif p_reason='never_submitted' then
  if s.status<>'ready' or s.submitted_at is not null or s.created_at>clock_timestamp()-interval '1 hour' then
   raise exception 'Checkout creation is not conclusively abandoned.' using errcode='55000'; end if;
  release_status:='expired';
 elsif p_reason='stripe_expired' then
  if s.status not in ('submitted','session_attached','terminal_review') or s.submitted_at is null or s.account_id is null
   or s.account_id is distinct from p_account or p_session is null or p_session !~ '^cs_[A-Za-z0-9_]+$'
   or (s.session_id is not null and s.session_id<>p_session) then
   raise exception 'Session is not verified as terminal for this attempt.' using errcode='55000'; end if;
  release_status:='expired';
 else raise exception 'Unsupported release reason.' using errcode='22023';
 end if;
 select id into fee_id from public.platform_fee_reservations where business_id=p_business and idempotency_key=s.stripe_key;
 if fee_id is not null and not public.release_platform_fee_reservation(fee_id,'stripe-release:mixed:'||p_booking,p_reason) then
  raise exception 'Platform fee must be reconciled before release.' using errcode='55000';
 end if;
 update public.mixed_checkout_payment_state set status='released',resolution_reason=p_reason,
   session_id=coalesce(p_session,session_id),next_reconcile_at=null where booking_id=p_booking;
 update public.bookings set status=release_status where id=p_booking and business_id=p_business;
 update public.booking_items set status=release_status where booking_id=p_booking and status='pending_payment';
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values)
 values(p_booking,p_business,case when p_actor is null then 'system' else 'staff' end,'mixed_checkout_released',
  jsonb_build_object('status',b.status),jsonb_build_object('status',release_status,'reason',p_reason,'actor_user_id',p_actor));
 return 'released';
end;
$$;

create function public.record_mixed_checkout_review(p_business uuid,p_booking uuid,p_reason text)
returns void language sql security definer set search_path=pg_catalog,public as $$
 update public.mixed_checkout_payment_state
 set resolution_reason=p_reason,next_reconcile_at=clock_timestamp()+interval '30 minutes'
 where business_id=p_business and booking_id=p_booking
   and ((status in ('submitted','session_attached','paid_review','terminal_review')
   and p_reason in ('provider_verification_pending','payment_mismatch','session_creation_unknown','finalization_requires_review','session_pending'))
    or (status='finalized' and p_reason='provider_refund_detected')
    or (status='released' and p_reason='finalization_requires_review'));
$$;

-- Manual refund creation happens in the existing connected-account dashboard.
-- This service boundary only records independently verified successful refunds.
create function public.resolve_mixed_checkout_refund(p_business uuid,p_booking uuid,p_actor uuid,p_refunds jsonb)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.bookings; s public.mixed_checkout_payment_state; paid public.payments; r jsonb; fee public.platform_fee_reservations;
begin
 select * into strict b from public.bookings where id=p_booking and business_id=p_business for update;
 select * into strict s from public.mixed_checkout_payment_state where booking_id=p_booking and business_id=p_business for update;
 if s.status='refunded' then return s.status; end if;
 if s.status<>'refund_required' or p_actor is null then raise exception 'This attempt is not eligible for manual refund verification.' using errcode='55000'; end if;
 select * into strict paid from public.payments where id=s.payment_id and business_id=p_business and booking_id=p_booking for update;
 if jsonb_typeof(p_refunds) is distinct from 'array' or not coalesce(
   (select sum((x->>'amount')::bigint)=paid.amount_cents and count(*)=count(distinct x->>'id')
    and bool_and(x->>'id' ~ '^re_[A-Za-z0-9_]+$' and (x->>'amount')::bigint>0) from jsonb_array_elements(p_refunds) x),false)
 then raise exception 'A verified full refund is required.' using errcode='55000'; end if;
 select * into fee from public.platform_fee_reservations where business_id=p_business and idempotency_key=s.stripe_key;
 if paid.platform_fee_cents>0 and (fee.id is null or
   (select coalesce(sum(f.fee_refund_cents),0) from public.platform_fee_refunds f
     where f.reservation_id=fee.id and f.status='succeeded' and f.provider_refund_id in
      (select x->>'id' from jsonb_array_elements(p_refunds) x))<>paid.platform_fee_cents)
 then raise exception 'The application fee refund requires reconciliation.' using errcode='55000'; end if;
 for r in select value from jsonb_array_elements(p_refunds) loop
  insert into public.payment_refunds(business_id,payment_id,provider_refund_id,idempotency_key,
   amount_cents,status,reason,requested_by,completed_at)
  values(p_business,paid.id,r->>'id','mixed-refund:'||(r->>'id'),(r->>'amount')::bigint,'succeeded',
   'Mixed rental inventory unavailable',p_actor,clock_timestamp())
  on conflict(business_id,idempotency_key) do nothing;
  if not exists(select from public.payment_refunds f where f.business_id=p_business and f.payment_id=paid.id
    and f.provider_refund_id=r->>'id' and f.amount_cents=(r->>'amount')::bigint and f.status='succeeded')
   then raise exception 'Refund ledger conflict needs review.' using errcode='55000'; end if;
 end loop;
 update public.payments set status='refunded',refunded_amount_cents=amount_cents where id=paid.id;
 update public.mixed_checkout_payment_state set status='refunded',resolution_reason='refund_verified' where booking_id=p_booking;
 update public.bookings set status='refunded',amount_paid_cents=paid.amount_cents,refunded_cents=paid.amount_cents,
   balance_due_cents=0 where id=p_booking and business_id=p_business;
 update public.booking_items set status='refunded' where booking_id=p_booking;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values)
 values(p_booking,p_business,'staff','mixed_checkout_refund_verified',jsonb_build_object('status',b.status),
  jsonb_build_object('status','refunded','actor_user_id',p_actor));
 return 'refunded';
end;
$$;

create function public.claim_mixed_checkout_fulfillment(p_business uuid,p_booking uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim uuid;
begin
 update public.mixed_checkout_payment_state set fulfillment_status='running',fulfillment_claim=gen_random_uuid(),
  fulfillment_retry_at=clock_timestamp()+interval '10 minutes'
 where business_id=p_business and booking_id=p_booking and status='finalized'
  and resolution_reason is null and fulfillment_status in ('pending','failed','running') and fulfillment_retry_at<=clock_timestamp()
 returning fulfillment_claim into claim;
 return claim;
end;
$$;

create function public.finish_mixed_checkout_fulfillment(p_business uuid,p_booking uuid,p_claim uuid,p_ok boolean)
returns void language sql security definer set search_path=pg_catalog,public as $$
 update public.mixed_checkout_payment_state set fulfillment_status=case when p_ok then 'complete' else 'failed' end,
  fulfillment_claim=null,fulfillment_retry_at=case when not p_ok then clock_timestamp()+interval '30 minutes' end
 where business_id=p_business and booking_id=p_booking and status='finalized' and fulfillment_claim=p_claim;
$$;

do $migration$
declare definition text; anchor constant text:='payment.status in (''ready'',''submitted'',''session_attached'',''paid_review'',''terminal_review'')';
begin
 definition:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
 if strpos(definition,anchor)=0 then raise exception 'Unexpected mixed invoice payment policy'; end if;
 execute replace(definition,anchor,'payment.status<>''finalized''');
end;
$migration$;

revoke all on function public.finalize_mixed_checkout(uuid,uuid,text,jsonb),
 public.release_mixed_checkout(uuid,uuid,text,text,text,uuid),public.record_mixed_checkout_review(uuid,uuid,text),
 public.resolve_mixed_checkout_refund(uuid,uuid,uuid,jsonb),public.claim_mixed_checkout_fulfillment(uuid,uuid),
 public.finish_mixed_checkout_fulfillment(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.finalize_mixed_checkout(uuid,uuid,text,jsonb),
 public.release_mixed_checkout(uuid,uuid,text,text,text,uuid),public.record_mixed_checkout_review(uuid,uuid,text),
 public.resolve_mixed_checkout_refund(uuid,uuid,uuid,jsonb),public.claim_mixed_checkout_fulfillment(uuid,uuid),
 public.finish_mixed_checkout_fulfillment(uuid,uuid,uuid,boolean) to service_role;
notify pgrst,'reload schema';
commit;
