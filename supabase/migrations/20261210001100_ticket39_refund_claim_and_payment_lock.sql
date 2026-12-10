-- Jira #39 Phase 5: durable claim boundaries for collection and refunds.
begin;

-- Recreate the existing claim RPC with the shared booking lock inside the same
-- transaction that creates the payment operation and payment attempt.
create or replace function public.claim_completed_job_payment_operation(
 p_business_id uuid,p_job_id uuid,p_invoice_id uuid,p_provider_account_id text,p_obligation_key text,
 p_customer_id uuid,p_payment_method_id uuid,p_amount_cents bigint,p_currency text
) returns table(operation_id uuid,payment_id uuid,payment_attempt_id uuid,local_idempotency_key text,stripe_idempotency_key text,status text,safe_retry_until timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_operation public.completed_job_payment_operations%rowtype; v_invoice public.invoices%rowtype; v_payment uuid; v_attempt uuid; v_key text;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 if p_amount_cents<=0 or nullif(trim(p_obligation_key),'') is null or nullif(trim(p_provider_account_id),'') is null then raise exception 'Invalid payment operation' using errcode='22023'; end if;
 perform public.lock_booking_financial_operations(p_business_id,(select b.id from public.bookings b where b.business_id=p_business_id and b.job_id=p_job_id limit 1));
 select * into v_invoice from public.invoices where id=p_invoice_id and business_id=p_business_id and not is_deleted for update;
 if not found or v_invoice.job_id is distinct from p_job_id then raise exception 'Invoice obligation not found' using errcode='P0002'; end if;
 select * into v_operation from public.completed_job_payment_operations where business_id=p_business_id and invoice_id=p_invoice_id and provider_account_id=p_provider_account_id and obligation_key=p_obligation_key for update;
 if found then return query select v_operation.id,v_operation.payment_id,v_operation.payment_attempt_id,v_operation.local_idempotency_key,v_operation.stripe_idempotency_key,v_operation.status,v_operation.safe_retry_until; return; end if;
 v_operation.id:=gen_random_uuid(); v_payment:=gen_random_uuid(); v_attempt:=gen_random_uuid(); v_key:='completed-job-operation:'||v_operation.id::text;
 insert into public.payments(id,business_id,customer_id,invoice_id,job_id,provider,provider_account_id,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents) values(v_payment,p_business_id,p_customer_id,p_invoice_id,p_job_id,'stripe',p_provider_account_id,p_amount_cents,'pending',v_key,'card',upper(p_currency),0);
 insert into public.payment_attempts(id,business_id,invoice_id,payment_id,payment_method_id,attempt_number,idempotency_key,status) values(v_attempt,p_business_id,p_invoice_id,v_payment,p_payment_method_id,1,v_key,'pending');
 insert into public.completed_job_payment_operations(id,business_id,job_id,invoice_id,provider_account_id,obligation_key,payment_id,payment_attempt_id,local_idempotency_key,stripe_idempotency_key) values(v_operation.id,p_business_id,p_job_id,p_invoice_id,p_provider_account_id,p_obligation_key,v_payment,v_attempt,v_key,v_key);
 return query select v_operation.id,v_payment,v_attempt,v_key,v_key,'ready'::text,now()+interval '24 hours';
end $$;

create or replace function public.claim_booking_amendment_refund_intent(p_business_id uuid,p_intent_id uuid)
returns table(intent_id uuid,payment_id uuid,allocation_cents bigint,provider text,provider_idempotency_key text,status text,manual_review boolean)
language plpgsql security definer set search_path=public as $$
declare i public.booking_amendment_refund_intents%rowtype; p public.payments%rowtype; used bigint; available bigint;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 select * into i from public.booking_amendment_refund_intents where id=p_intent_id and business_id=p_business_id for update;
 if not found then raise exception 'Refund intent not found' using errcode='P0002'; end if;
 perform public.lock_booking_financial_operations(p_business_id,i.booking_id);
 select * into p from public.payments where id=i.payment_id and business_id=p_business_id for update;
 if not found or p.status not in ('succeeded','partially_refunded','refunded') then
  update public.booking_amendment_refund_intents set status='manual_review',failure_reason='Collected payment is unavailable',updated_at=now() where id=i.id;
  return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true; return;
 end if;
 select coalesce(sum(amount_cents),0)::bigint into used from public.payment_refunds where business_id=p_business_id and payment_id=p.id and status in ('pending','requires_action','succeeded');
 available:=greatest(0,p.amount_cents-coalesce(p.refunded_amount_cents,0)-used);
 if i.allocation_cents>available then
  update public.booking_amendment_refund_intents set status='manual_review',failure_reason='Refund allocation exceeds collected refundable payment capacity',updated_at=now() where id=i.id;
  return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true; return;
 end if;
 insert into public.payment_refunds(id,business_id,payment_id,idempotency_key,amount_cents,status,refund_method,reason,internal_notes)
 values(i.id,p_business_id,p.id,i.provider_idempotency_key,i.allocation_cents,'pending','provider','Automatic setup amendment refund','Linked to booking amendment refund intent')
 on conflict (id) do nothing;
 if i.status in ('succeeded','processing') then return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,i.status,false; return; end if;
 update public.booking_amendment_refund_intents set status='processing',updated_at=now() where id=i.id;
 return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'processing'::text,false;
end $$;

revoke all on function public.claim_booking_amendment_refund_intent(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_booking_amendment_refund_intent(uuid,uuid) to service_role;
commit;
