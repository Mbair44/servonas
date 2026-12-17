-- P0: validate the current obligation inside the canonical payment claim.
begin;
create or replace function public.claim_completed_job_payment_operation(
 p_business_id uuid,p_job_id uuid,p_invoice_id uuid,p_provider_account_id text,p_obligation_key text,
 p_customer_id uuid,p_payment_method_id uuid,p_amount_cents bigint,p_currency text
) returns table(operation_id uuid,payment_id uuid,payment_attempt_id uuid,local_idempotency_key text,stripe_idempotency_key text,status text,safe_retry_until timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_operation public.completed_job_payment_operations%rowtype; v_invoice public.invoices%rowtype; v_booking_id uuid; v_booking public.bookings%rowtype; v_expected bigint; v_existing_amount bigint; v_payment uuid; v_attempt uuid; v_key text;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 if p_amount_cents<=0 or p_obligation_key is distinct from 'completion_balance_v1' or nullif(trim(p_provider_account_id),'') is null then raise exception 'Invalid payment operation' using errcode='22023'; end if;
 select id into v_booking_id from public.bookings where business_id=p_business_id and job_id=p_job_id order by created_at desc limit 1;
 if v_booking_id is not null then perform public.lock_booking_financial_operations(p_business_id,v_booking_id); end if;
 select * into v_invoice from public.invoices where id=p_invoice_id and business_id=p_business_id and not is_deleted for update;
 if not found or v_invoice.job_id is distinct from p_job_id or v_invoice.customer_id is distinct from p_customer_id then raise exception 'Invoice obligation not found' using errcode='P0002'; end if;
 if not exists(select 1 from public.jobs j where j.id=p_job_id and j.business_id=p_business_id and j.status='completed' and not j.is_deleted) then
  raise exception 'Completed job is required' using errcode='55000';
 end if;
 if upper(p_currency) is distinct from upper(v_invoice.currency) then raise exception 'Currency mismatch' using errcode='22023'; end if;
 if v_invoice.status not in ('draft','ready','sent','viewed','partially_paid','overdue') then
  raise exception 'Invoice is not collectible' using errcode='55000';
 end if;
 -- Serialize with other booking financial writers, then recheck the amount.
 v_expected:=greatest(0,coalesce(v_invoice.balance_due_cents,0));
 if v_booking_id is not null then
  select * into v_booking from public.bookings where id=v_booking_id and business_id=p_business_id for update;
  if v_booking.payment_reconciliation_status='reconciliation_required' then
   raise exception 'Booking requires reconciliation' using errcode='55000';
  end if;
  select greatest(0,coalesce(v_booking.total_cents,0)+coalesce(sum(coalesce((a.adjustment_snapshot->>'totalDeltaCents')::bigint,0)),0)
    -coalesce(v_booking.amount_paid_cents,0)+coalesce(v_booking.refunded_cents,0))
   into v_expected from public.booking_amendment_financial_adjustments a
   where a.business_id=p_business_id and a.booking_id=v_booking_id;
  if v_expected is distinct from v_booking.balance_due_cents or v_expected is distinct from v_invoice.balance_due_cents then
   raise exception 'Booking and invoice balances require reconciliation' using errcode='55000';
  end if;
  if v_booking.final_payment_authorized_at is null or nullif(v_booking.stripe_customer_id,'') is null or nullif(v_booking.stripe_payment_method_id,'') is null then
   raise exception 'Customer payment authorization is required' using errcode='42501';
  end if;
 end if;
 if not exists(select 1 from public.business_payment_accounts a where a.business_id=p_business_id and a.provider='stripe' and a.provider_account_id=p_provider_account_id and a.charges_enabled) then
  raise exception 'Payment account is unavailable' using errcode='42501';
 end if;
 if v_booking_id is null and not exists(
  select 1 from public.customer_billing_profiles c join public.customer_payment_methods m
   on m.id=c.default_payment_method_id and m.business_id=c.business_id
  where c.business_id=p_business_id and c.customer_id=p_customer_id and c.autopay_enabled
   and m.id=p_payment_method_id and m.status='active'
 ) then raise exception 'Customer payment authorization is required' using errcode='42501'; end if;
 if v_expected<=0 or p_amount_cents is distinct from v_expected then
  raise exception 'Collectible balance changed' using errcode='40001';
 end if;
 select * into v_operation from public.completed_job_payment_operations
  where business_id=p_business_id and invoice_id=p_invoice_id and obligation_key=p_obligation_key for update;
 if found and v_operation.provider_account_id<>p_provider_account_id then
  raise exception 'Payment account changed; reconciliation required' using errcode='55000';
 end if;
 if exists(select 1 from public.payments p where p.business_id=p_business_id
   and (p.invoice_id=p_invoice_id or p.job_id=p_job_id or (v_booking_id is not null and p.booking_id=v_booking_id))
   and p.status in ('pending','processing','requires_action') and p.id is distinct from v_operation.payment_id) then
  raise exception 'Another payment is pending reconciliation' using errcode='55000';
 end if;
 if v_operation.id is not null then
  select amount_cents into v_existing_amount from public.payments where id=v_operation.payment_id and business_id=p_business_id;
  if v_existing_amount is distinct from p_amount_cents then
   raise exception 'Payment amount changed; reconciliation required' using errcode='55000';
  end if;
  if v_operation.status='ready' and v_operation.safe_retry_until<=now() then
   update public.completed_job_payment_operations set status='quarantined',quarantine_reason='retry_window_expired',updated_at=now() where id=v_operation.id;
   v_operation.status:='quarantined';
  end if;
  return query select v_operation.id,v_operation.payment_id,v_operation.payment_attempt_id,v_operation.local_idempotency_key,v_operation.stripe_idempotency_key,v_operation.status,v_operation.safe_retry_until;
  return;
 end if;

 v_operation.id:=gen_random_uuid(); v_payment:=gen_random_uuid(); v_attempt:=gen_random_uuid(); v_key:='completed-job-operation:'||v_operation.id::text;
 insert into public.payments(id,business_id,customer_id,invoice_id,job_id,provider,provider_account_id,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents) values(v_payment,p_business_id,p_customer_id,p_invoice_id,p_job_id,'stripe',p_provider_account_id,p_amount_cents,'pending',v_key,'card',upper(p_currency),0);
 insert into public.payment_attempts(id,business_id,invoice_id,payment_id,payment_method_id,attempt_number,idempotency_key,status) values(v_attempt,p_business_id,p_invoice_id,v_payment,p_payment_method_id,1,v_key,'pending');
 insert into public.completed_job_payment_operations(id,business_id,job_id,invoice_id,provider_account_id,obligation_key,payment_id,payment_attempt_id,local_idempotency_key,stripe_idempotency_key) values(v_operation.id,p_business_id,p_job_id,p_invoice_id,p_provider_account_id,p_obligation_key,v_payment,v_attempt,v_key,v_key);
 return query select v_operation.id,v_payment,v_attempt,v_key,v_key,'ready'::text,now()+interval '24 hours';
end $$;

revoke all on function public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text) to service_role;
commit;
