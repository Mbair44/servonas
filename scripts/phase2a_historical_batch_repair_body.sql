-- Shared #99 historical batch repair body.
-- The caller must provide a temporary table named repair_targets with the
-- approved target columns. This file is identical in synthetic and production
-- executions; only target initialization and disposition differ.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$
declare
  t record;
  v_customer_before uuid;
  v_customer_after uuid;
  v_stripe_customer_before text;
  v_stripe_customer_after text;
  v_payment_method_before text;
  v_payment_method_after text;
  v_payment_id uuid;
  v_job_status text;
  v_count integer;
  v_linked_count integer;
  v_audit_count integer;
  v_ledger bigint;
  batch_gross bigint := 0;
  batch_processing_fee bigint := 0;
  batch_platform_fee bigint := 0;
  batch_net bigint := 0;
  batch_paid bigint := 0;
  batch_due bigint := 0;
begin
  select count(*) into v_count from repair_targets;
  if v_count <> 8 then raise exception 'expected exactly eight repair targets, found %',v_count; end if;
  if (select count(distinct booking_id) from repair_targets) <> 8
     or (select count(distinct job_id) from repair_targets) <> 8
     or (select count(distinct payment_intent_id) from repair_targets) <> 8
     or (select count(distinct checkout_session_id) from repair_targets) <> 8
     or (select count(distinct charge_id) from repair_targets) <> 8
     or (select count(distinct webhook_id) from repair_targets) <> 8
  then raise exception 'repair targets must contain eight distinct booking, job, payment and webhook identities'; end if;

  for t in select * from repair_targets order by booking_number loop
    select b.customer_id,b.stripe_customer_id,b.stripe_payment_method_id
      into v_customer_before,v_stripe_customer_before,v_payment_method_before
    from public.bookings b
    where b.business_id=t.business_id and b.id=t.booking_id and b.job_id=t.job_id
      and b.total_cents=t.total_cents
      and b.amount_paid_cents=t.paid_cents
      and b.balance_due_cents=t.due_cents
      and b.balance_charge_scheduled_for=t.scheduled_for
      and b.final_payment_authorized_at=t.authorized_at
      and b.status=t.booking_status
      and b.paid_at=t.paid_at
      and b.payment_reconciliation_status=t.reconciliation_status
    for update;
    if not found then raise exception 'booking % pre-repair snapshot mismatch',t.booking_number; end if;
    if v_customer_before is distinct from t.customer_id or v_stripe_customer_before is null or v_payment_method_before is null then raise exception 'booking % customer/payment identity mismatch',t.booking_number; end if;

    select j.status into v_job_status from public.jobs j where j.business_id=t.business_id and j.id=t.job_id for update;
    if v_job_status is distinct from t.job_status then raise exception 'booking % job lifecycle mismatch',t.booking_number; end if;

    if not exists(select 1 from public.payment_webhook_events e where e.id=t.webhook_id and e.provider='stripe' and e.provider_account_id=t.provider_account_id and e.event_type='checkout.session.completed' and e.processing_status='processed' and e.safe_metadata->>'business_id'=t.business_id::text and e.safe_metadata->>'booking_id'=t.booking_id::text and e.safe_metadata->>'job_id'=t.job_id::text and e.safe_metadata->>'payment_intent_id'=t.payment_intent_id and e.safe_metadata->>'checkout_session_id'=t.checkout_session_id and e.safe_metadata->>'payment_status'='succeeded') then raise exception 'booking % source webhook mismatch',t.booking_number; end if;
    if exists(select 1 from public.payments p left join public.invoices i on i.business_id=p.business_id and i.id=p.invoice_id where p.business_id=t.business_id and (p.booking_id=t.booking_id or p.job_id=t.job_id or i.job_id=t.job_id or p.provider_payment_intent_id=t.payment_intent_id or p.provider_checkout_session_id=t.checkout_session_id or p.provider_charge_id=t.charge_id)) then raise exception 'booking % duplicate payment identity',t.booking_number; end if;
    if exists(select 1 from public.payment_attempts pa left join public.invoices i on i.business_id=pa.business_id and i.id=pa.invoice_id where pa.business_id=t.business_id and (pa.provider_payment_intent_id=t.payment_intent_id or i.job_id=t.job_id) and pa.status in ('pending','processing','requires_action','succeeded')) then raise exception 'booking % payment attempt exists',t.booking_number; end if;
    if exists(select 1 from public.completed_job_payment_operations o where o.business_id=t.business_id and o.job_id=t.job_id and o.status in ('ready','provider_pending','processing','quarantined')) then raise exception 'booking % active operation exists',t.booking_number; end if;
    if exists(select 1 from public.billing_audit_events a where a.business_id=t.business_id and a.job_id=t.job_id and a.event_type='historical_payment_repair' and a.metadata->>'payment_intent_id'=t.payment_intent_id) then raise exception 'booking % was already repaired',t.booking_number; end if;

    perform public.record_rental_stripe_payment(t.business_id,t.booking_id,t.customer_id,t.job_id,null,t.provider_account_id,t.payment_intent_id,t.checkout_session_id,t.charge_id,t.gross_cents,t.processing_fee_cents,t.platform_fee_cents,t.net_cents,'USD','card',t.paid_at,'deposit','historical-repair:booking-'||t.booking_number||':'||t.payment_intent_id);

    select p.id into strict v_payment_id from public.payments p where p.business_id=t.business_id and p.booking_id=t.booking_id and p.job_id=t.job_id and p.provider='stripe' and p.provider_account_id=t.provider_account_id and p.provider_payment_intent_id=t.payment_intent_id and p.provider_checkout_session_id=t.checkout_session_id and p.provider_charge_id=t.charge_id and p.amount_cents=t.gross_cents and p.processing_fee_cents=t.processing_fee_cents and p.platform_fee_cents=t.platform_fee_cents and p.net_amount_cents=t.net_cents and coalesce(p.refunded_amount_cents,0)=0 and p.status='succeeded' and p.paid_at is not distinct from t.paid_at;

    update public.bookings b set amount_paid_cents=t.paid_cents,balance_due_cents=t.due_cents,balance_charge_scheduled_for=t.scheduled_for,final_payment_authorized_at=t.authorized_at,status=t.booking_status,paid_at=t.paid_at,payment_reconciliation_status=t.reconciliation_status where b.business_id=t.business_id and b.id=t.booking_id;

    select b.customer_id,b.stripe_customer_id,b.stripe_payment_method_id into v_customer_after,v_stripe_customer_after,v_payment_method_after from public.bookings b where b.business_id=t.business_id and b.id=t.booking_id;
    if v_customer_after is distinct from v_customer_before or v_stripe_customer_after is distinct from v_stripe_customer_before or v_payment_method_after is distinct from v_payment_method_before then raise exception 'booking % saved identity changed',t.booking_number; end if;

    insert into public.billing_audit_events(business_id,customer_id,job_id,payment_id,event_type,metadata) values(t.business_id,t.customer_id,t.job_id,v_payment_id,'historical_payment_repair',jsonb_build_object('source_webhook_id',t.webhook_id,'payment_intent_id',t.payment_intent_id,'provider_account_id',t.provider_account_id,'provider_charge_id',t.charge_id,'provider_checkout_session_id',t.checkout_session_id,'historical_payment_timestamp',t.paid_at,'historical_payment_timestamp_provenance','booking_paid_at from approved preflight; corroborated by processed checkout webhook; not an independently retrieved Stripe Charge timestamp','gross_cents',t.gross_cents,'processing_fee_cents',t.processing_fee_cents,'platform_fee_cents',t.platform_fee_cents,'net_cents',t.net_cents));

    select count(*),coalesce(sum(x.amount_cents-coalesce(x.refunded_amount_cents,0)),0) into v_linked_count,v_ledger from (select distinct p.id,p.amount_cents,p.refunded_amount_cents from public.payments p left join public.invoices i on i.business_id=p.business_id and i.id=p.invoice_id where p.business_id=t.business_id and (p.booking_id=t.booking_id or p.job_id=t.job_id or i.job_id=t.job_id) and p.status in ('succeeded','partially_refunded','refunded')) x;
    select count(*) into v_audit_count from public.billing_audit_events a where a.business_id=t.business_id and a.job_id=t.job_id and a.payment_id=v_payment_id and a.event_type='historical_payment_repair';
    if v_linked_count<>1 or v_ledger is distinct from t.gross_cents or v_audit_count<>1 then raise exception 'booking % post-repair ledger/audit invariant failed',t.booking_number; end if;
    if exists(select 1 from public.payment_refunds r where r.business_id=t.business_id and r.payment_id=v_payment_id and coalesce(r.status,'')<>'canceled') then raise exception 'booking % refund exists',t.booking_number; end if;
    if exists(select 1 from public.payment_attempts pa left join public.invoices i on i.business_id=pa.business_id and i.id=pa.invoice_id where pa.business_id=t.business_id and (pa.provider_payment_intent_id=t.payment_intent_id or i.job_id=t.job_id) and pa.status in ('pending','processing','requires_action','succeeded')) then raise exception 'booking % payment attempt appeared',t.booking_number; end if;
    if exists(select 1 from public.completed_job_payment_operations o where o.business_id=t.business_id and o.job_id=t.job_id and o.status in ('ready','provider_pending','processing','quarantined')) then raise exception 'booking % active operation appeared',t.booking_number; end if;
    if not exists(select 1 from public.bookings b where b.business_id=t.business_id and b.id=t.booking_id and b.total_cents=t.total_cents and b.amount_paid_cents=t.paid_cents and b.balance_due_cents=t.due_cents and b.balance_charge_scheduled_for=t.scheduled_for and b.final_payment_authorized_at=t.authorized_at and b.status=t.booking_status and b.paid_at=t.paid_at and b.payment_reconciliation_status=t.reconciliation_status and b.customer_id=t.customer_id and b.stripe_customer_id is not distinct from v_stripe_customer_before and b.stripe_payment_method_id is not distinct from v_payment_method_before) then raise exception 'booking % post-repair snapshot mismatch',t.booking_number; end if;
    if not exists(select 1 from public.jobs j where j.business_id=t.business_id and j.id=t.job_id and j.status=t.job_status) then raise exception 'booking % post-repair lifecycle changed',t.booking_number; end if;
  end loop;

  select count(*),coalesce(sum(p.amount_cents),0),coalesce(sum(p.processing_fee_cents),0),coalesce(sum(p.platform_fee_cents),0),coalesce(sum(p.net_amount_cents),0) into v_count,batch_gross,batch_processing_fee,batch_platform_fee,batch_net from public.payments p join repair_targets rt on rt.business_id=p.business_id and rt.payment_intent_id=p.provider_payment_intent_id;
  select coalesce(sum(b.amount_paid_cents),0),coalesce(sum(b.balance_due_cents),0) into batch_paid,batch_due from public.bookings b join repair_targets rt on rt.business_id=b.business_id and rt.booking_id=b.id;
  select count(*) into v_audit_count from public.billing_audit_events a join repair_targets rt on rt.business_id=a.business_id and rt.job_id=a.job_id where a.event_type='historical_payment_repair' and a.metadata->>'payment_intent_id'=rt.payment_intent_id;
  if v_count<>8 or batch_gross<>89375 or batch_processing_fee<>2832 or batch_platform_fee<>0 or batch_net<>86543 or batch_paid<>89375 or batch_due<>89375 or v_audit_count<>8 then raise exception 'batch totals or audit count failed'; end if;
end $$;
