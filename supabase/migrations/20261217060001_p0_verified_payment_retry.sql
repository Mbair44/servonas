-- A new provider identity is permitted only after a trusted backend has
-- verified the previous Stripe intent is canceled. Old ledger rows are retained.
begin;
create function public.prepare_p0_completed_payment_retry(
 p_business_id uuid,p_operation_id uuid,p_expected_payment_id uuid,p_verified_intent text
) returns boolean language plpgsql security definer set search_path=public as $$
declare o public.completed_job_payment_operations; p public.payments; i public.invoices;
 b uuid; new_payment uuid:=gen_random_uuid(); new_attempt uuid:=gen_random_uuid(); k text; n integer;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into o from public.completed_job_payment_operations where id=p_operation_id and business_id=p_business_id;
 if not found then return false; end if;
 select id into b from public.bookings where business_id=p_business_id and job_id=o.job_id order by created_at desc limit 1;
 if b is not null then perform public.lock_booking_financial_operations(p_business_id,b); end if;
 select * into i from public.invoices where id=o.invoice_id and business_id=p_business_id for update;
 select * into o from public.completed_job_payment_operations where id=p_operation_id and business_id=p_business_id for update;
 if o.payment_id is distinct from p_expected_payment_id or o.status not in ('canceled','failed')
   or nullif(p_verified_intent,'') is null or o.provider_payment_intent_id is distinct from p_verified_intent then return false; end if;
 select * into p from public.payments where id=o.payment_id and business_id=p_business_id for update;
 if not found or p.status not in ('canceled','failed') or i.status not in ('draft','ready','sent','viewed','partially_paid','overdue')
  or coalesce(i.balance_due_cents,0)<=0 or i.balance_due_cents is distinct from p.amount_cents then return false; end if;
 if exists(select 1 from public.payments x where x.business_id=p_business_id
   and (x.invoice_id=o.invoice_id or x.job_id=o.job_id or (b is not null and x.booking_id=b))
   and x.status in ('pending','processing','requires_action')) then return false; end if;
 k:='completed-job-retry:'||new_payment::text;
 select coalesce(max(a.attempt_number),0)+1 into n from public.payment_attempts a where a.business_id=p_business_id and a.invoice_id=o.invoice_id;
 insert into public.payments(id,business_id,customer_id,invoice_id,job_id,provider,provider_account_id,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents)
 values(new_payment,p_business_id,p.customer_id,o.invoice_id,o.job_id,'stripe',o.provider_account_id,p.amount_cents,'pending',k,'card',p.currency,0);
 insert into public.payment_attempts(id,business_id,invoice_id,payment_id,payment_method_id,attempt_number,idempotency_key,status)
 select new_attempt,p_business_id,o.invoice_id,new_payment,a.payment_method_id,n,k,'pending'
 from public.payment_attempts a where a.id=o.payment_attempt_id and a.business_id=p_business_id;
 if not found then raise exception 'Previous attempt unavailable' using errcode='55000'; end if;
 insert into public.billing_audit_events(business_id,customer_id,job_id,invoice_id,payment_id,event_type,metadata)
 values(p_business_id,p.customer_id,o.job_id,o.invoice_id,new_payment,'completed_payment_retry_prepared',
  jsonb_build_object('previous_payment_id',o.payment_id,'previous_attempt_id',o.payment_attempt_id,'canceled_intent',p_verified_intent));
 update public.completed_job_payment_operations set payment_id=new_payment,payment_attempt_id=new_attempt,
  local_idempotency_key=k,stripe_idempotency_key=k,provider_payment_intent_id=null,status='ready',
  safe_retry_until=now()+interval '24 hours',updated_at=now() where id=o.id;
 return true;
end $$;
revoke all on function public.prepare_p0_completed_payment_retry(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.prepare_p0_completed_payment_retry(uuid,uuid,uuid,text) to service_role;
commit;
