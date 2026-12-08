-- Reusable atomic historical deposit repair regression.
-- Synthetic fixture only; never run against production.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create temporary table targets as
select b.id booking_id,b.business_id,b.customer_id,b.job_id,
       (case row_number() over(order by b.id) when 1 then 3000 when 2 then 24500 when 3 then 18500 when 4 then 45000 when 5 then 37500 when 6 then 18500 when 7 then 9250 else 22500 end)::bigint total_cents,
       b.amount_paid_cents paid_before,b.balance_due_cents due_before,
       b.balance_charge_scheduled_for schedule_before,
       b.final_payment_authorized_at auth_before,b.status status_before,
       b.paid_at paid_at_before,b.payment_reconciliation_status recon_before,
       b.stripe_customer_id stripe_customer_before,
       b.stripe_payment_method_id payment_method_before,
       row_number() over(order by b.id)::int n,
       ('pi_issue99_batch_'||row_number() over(order by b.id)) payment_intent_id,
       ('cs_issue99_batch_'||row_number() over(order by b.id)) checkout_session_id,
       ('ch_issue99_batch_'||row_number() over(order by b.id)) charge_id,
       ('40000000-0000-0000-0000-'||lpad((100+row_number() over(order by b.id))::text,12,'0'))::uuid webhook_id,
       (case row_number() over(order by b.id) when 1 then 1500 when 2 then 12250 when 3 then 9250 when 4 then 22500 when 5 then 18750 when 6 then 9250 when 7 then 4625 else 11250 end)::bigint gross_cents,
       (case row_number() over(order by b.id) when 1 then 74 when 2 then 385 when 3 then 298 when 4 then 683 when 5 then 574 when 6 then 298 when 7 then 164 else 356 end)::bigint processing_fee_cents,
       0::bigint platform_fee_cents,
       (case row_number() over(order by b.id) when 1 then 1426 when 2 then 11865 when 3 then 8952 when 4 then 21817 when 5 then 18176 when 6 then 8952 when 7 then 4461 else 10894 end)::bigint net_cents,
       ('2035-11-30 12:00:01+00'::timestamptz) provider_paid_at
from public.bookings b
where b.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
  and b.id::text like '30000000-0000-0000-0000-%';

do $$
declare t record; v_payment_id uuid; linked_count integer; audit_count integer;
begin
  if (select count(*) from targets) <> 8 then raise exception 'eight target rows required'; end if;
  for t in select * from targets order by n loop
    perform 1 from public.bookings where id=t.booking_id and business_id=t.business_id and total_cents=t.total_cents for update;
    if not found
       or (select total_cents from public.bookings where id=t.booking_id) is distinct from t.total_cents
       or (select amount_paid_cents from public.bookings where id=t.booking_id) is distinct from t.paid_before
       or (select balance_due_cents from public.bookings where id=t.booking_id) is distinct from t.due_before
       or (select balance_charge_scheduled_for from public.bookings where id=t.booking_id) is distinct from t.schedule_before
       or (select final_payment_authorized_at from public.bookings where id=t.booking_id) is distinct from t.auth_before
       or (select status from public.bookings where id=t.booking_id) is distinct from t.status_before
       or (select paid_at from public.bookings where id=t.booking_id) is distinct from t.paid_at_before
       or (select payment_reconciliation_status from public.bookings where id=t.booking_id) is distinct from t.recon_before
       or (select customer_id from public.bookings where id=t.booking_id) is distinct from t.customer_id
    then raise exception 'booking % snapshot changed before repair (expected total %, paid %, due %, schedule %, authorization %, status %, paid_at %, reconciliation %, customer %)', t.n,t.total_cents,t.paid_before,t.due_before,t.schedule_before,t.auth_before,t.status_before,t.paid_at_before,t.recon_before,t.customer_id; end if;
    perform 1 from public.jobs where id=t.job_id and business_id=t.business_id and status='scheduled' for update;
    if not found then raise exception 'job lifecycle changed before repair'; end if;
    if exists(select 1 from public.payments p left join public.invoices i on i.business_id=p.business_id and i.id=p.invoice_id where p.business_id=t.business_id and (p.booking_id=t.booking_id or p.job_id=t.job_id or i.job_id=t.job_id or p.provider_payment_intent_id=t.payment_intent_id)) then raise exception 'duplicate payment'; end if;
    if exists(select 1 from public.payment_attempts pa left join public.invoices i on i.business_id=pa.business_id and i.id=pa.invoice_id where pa.business_id=t.business_id and (pa.provider_payment_intent_id=t.payment_intent_id or i.job_id=t.job_id) and pa.status in ('pending','processing','requires_action','succeeded')) then raise exception 'payment attempt exists'; end if;
    if exists(select 1 from public.completed_job_payment_operations o where o.business_id=t.business_id and o.job_id=t.job_id and o.status in ('ready','provider_pending','processing','quarantined')) then raise exception 'active operation exists'; end if;
    if not exists(select 1 from public.payment_webhook_events e where e.id=t.webhook_id and e.provider='stripe' and e.provider_account_id='acct_fixture_csb' and e.event_type='checkout.session.completed' and e.processing_status='processed' and e.safe_metadata->>'business_id'=t.business_id::text and e.safe_metadata->>'booking_id'=t.booking_id::text and e.safe_metadata->>'job_id'=t.job_id::text and e.safe_metadata->>'payment_intent_id'=t.payment_intent_id and e.safe_metadata->>'checkout_session_id'=t.checkout_session_id and e.safe_metadata->>'payment_status'='succeeded') then raise exception 'booking % source webhook identity mismatch',t.n; end if;
    perform public.record_rental_stripe_payment(t.business_id,t.booking_id,t.customer_id,t.job_id,null,'acct_fixture_csb',t.payment_intent_id,t.checkout_session_id,t.charge_id,t.gross_cents,t.processing_fee_cents,t.platform_fee_cents,t.net_cents,'USD','card',t.provider_paid_at,'deposit','issue99:batch:'||t.payment_intent_id);
    select p.id into strict v_payment_id from public.payments p where p.business_id=t.business_id and p.booking_id=t.booking_id and p.job_id=t.job_id and p.provider_payment_intent_id=t.payment_intent_id and p.provider_charge_id=t.charge_id and p.amount_cents=t.gross_cents and p.processing_fee_cents=t.processing_fee_cents and p.platform_fee_cents=t.platform_fee_cents and p.net_amount_cents=t.net_cents and coalesce(p.refunded_amount_cents,0)=0 and p.status='succeeded';
    update public.bookings set amount_paid_cents=t.paid_before,balance_due_cents=t.due_before,balance_charge_scheduled_for=t.schedule_before,final_payment_authorized_at=t.auth_before,status=t.status_before,paid_at=t.paid_at_before,payment_reconciliation_status=t.recon_before where id=t.booking_id and business_id=t.business_id;
    insert into public.billing_audit_events(business_id,customer_id,job_id,payment_id,event_type,metadata) values(t.business_id,t.customer_id,t.job_id,v_payment_id,'historical_payment_repair',jsonb_build_object('source_webhook_id',t.webhook_id,'payment_intent_id',t.payment_intent_id,'historical_provider_timestamp',t.provider_paid_at));
    select count(*) into linked_count from (select distinct p.id from public.payments p left join public.invoices i on i.business_id=p.business_id and i.id=p.invoice_id where p.business_id=t.business_id and (p.booking_id=t.booking_id or p.job_id=t.job_id or i.job_id=t.job_id) and p.status in ('succeeded','partially_refunded','refunded')) x;
    select count(*) into audit_count from public.billing_audit_events a where a.business_id=t.business_id and a.job_id=t.job_id and a.event_type='historical_payment_repair' and a.payment_id=v_payment_id;
    if linked_count<>1 or audit_count<>1 or exists(select 1 from public.payment_refunds r where r.business_id=t.business_id and r.payment_id=v_payment_id and coalesce(r.status,'')<>'canceled') then raise exception 'booking % post-repair payment/audit/refund invariant failed',t.n; end if;
    if not exists(select 1 from public.payments p where p.id=v_payment_id and p.provider_account_id='acct_fixture_csb' and p.provider_payment_intent_id=t.payment_intent_id and p.provider_checkout_session_id=t.checkout_session_id and p.provider_charge_id=t.charge_id and p.paid_at is not distinct from t.provider_paid_at and p.status='succeeded' and coalesce(p.refunded_amount_cents,0)=0) then raise exception 'booking % post-repair provider identity/timestamp mismatch',t.n; end if;
    if not exists(select 1 from public.bookings b where b.id=t.booking_id and b.business_id=t.business_id and b.total_cents is not distinct from t.total_cents and b.amount_paid_cents is not distinct from t.paid_before and b.balance_due_cents is not distinct from t.due_before and b.balance_charge_scheduled_for is not distinct from t.schedule_before and b.final_payment_authorized_at is not distinct from t.auth_before and b.status is not distinct from t.status_before and b.paid_at is not distinct from t.paid_at_before and b.payment_reconciliation_status is not distinct from t.recon_before and b.customer_id is not distinct from t.customer_id and b.stripe_customer_id is not distinct from t.stripe_customer_before and b.stripe_payment_method_id is not distinct from t.payment_method_before) then raise exception 'booking % post-repair booking snapshot mismatch',t.n; end if;
    if exists(select 1 from public.payment_attempts pa left join public.invoices i on i.business_id=pa.business_id and i.id=pa.invoice_id where pa.business_id=t.business_id and (pa.provider_payment_intent_id=t.payment_intent_id or i.job_id=t.job_id) and pa.status in ('pending','processing','requires_action','succeeded')) then raise exception 'booking % post-repair payment attempt exists',t.n; end if;
    if exists(select 1 from public.completed_job_payment_operations o where o.business_id=t.business_id and o.job_id=t.job_id and o.status in ('ready','provider_pending','processing','quarantined')) then raise exception 'booking % post-repair active operation exists',t.n; end if;
  end loop;
end $$;

do $$ declare gross bigint; fees bigint; platform bigint; net bigint; paid bigint; due bigint; rows integer; audits integer;
begin
  select count(*),sum(amount_cents),sum(processing_fee_cents),sum(platform_fee_cents),sum(net_amount_cents) into rows,gross,fees,platform,net from public.payments p where p.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and p.provider_payment_intent_id like 'pi_issue99_batch_%';
  select sum(amount_paid_cents),sum(balance_due_cents) into paid,due from public.bookings where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and id::text like '30000000-0000-0000-0000-%';
  select count(*) into audits from public.billing_audit_events where event_type='historical_payment_repair' and metadata->>'payment_intent_id' like 'pi_issue99_batch_%';
  if rows<>8 or gross<>89375 or fees<>2832 or platform<>0 or net<>86543 or paid<>89375 or due<>89375 or audits<>8 then raise exception 'batch totals failed'; end if;
end $$;

select 'historical_batch_repair: PASS' as result;
rollback;
