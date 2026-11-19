-- Durable, quarantine-first identity for automatic completed-job card charges.
begin;

create table public.completed_job_payment_operations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  job_id uuid not null,
  invoice_id uuid not null,
  provider_account_id text not null,
  obligation_key text not null,
  payment_id uuid not null,
  payment_attempt_id uuid not null,
  local_idempotency_key text not null,
  stripe_idempotency_key text not null,
  provider_payment_intent_id text,
  status text not null default 'ready' check (status in ('ready','provider_pending','quarantined','resolved','failed')),
  safe_retry_until timestamptz not null default (now() + interval '24 hours'),
  quarantine_reason text,
  reconciliation_evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(reconciliation_evidence)='object'),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), resolved_at timestamptz,
  unique (business_id,invoice_id,provider_account_id,obligation_key),
  unique (payment_id), unique (payment_attempt_id),
  unique (provider_account_id,stripe_idempotency_key),
  foreign key (business_id,job_id) references public.jobs(business_id,id) on delete restrict,
  foreign key (business_id,invoice_id) references public.invoices(business_id,id) on delete restrict,
  foreign key (business_id,payment_id) references public.payments(business_id,id) on delete restrict,
  foreign key (business_id,payment_attempt_id) references public.payment_attempts(business_id,id) on delete restrict
);
create index completed_job_payment_operations_pending_idx on public.completed_job_payment_operations(status,safe_retry_until) where status in ('ready','provider_pending','quarantined');
alter table public.completed_job_payment_operations enable row level security;
revoke all on public.completed_job_payment_operations from anon,authenticated;

create or replace function public.claim_completed_job_payment_operation(
 p_business_id uuid,p_job_id uuid,p_invoice_id uuid,p_provider_account_id text,p_obligation_key text,
 p_customer_id uuid,p_payment_method_id uuid,p_amount_cents bigint,p_currency text
) returns table(operation_id uuid,payment_id uuid,payment_attempt_id uuid,local_idempotency_key text,stripe_idempotency_key text,status text,safe_retry_until timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_operation public.completed_job_payment_operations%rowtype; v_invoice public.invoices%rowtype; v_payment uuid; v_attempt uuid; v_key text;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 if p_amount_cents<=0 or nullif(trim(p_obligation_key),'') is null or nullif(trim(p_provider_account_id),'') is null then raise exception 'Invalid payment operation' using errcode='22023'; end if;
 select * into v_invoice from public.invoices where id=p_invoice_id and business_id=p_business_id and not is_deleted for update;
 if not found or v_invoice.job_id is distinct from p_job_id then raise exception 'Invoice obligation not found' using errcode='P0002'; end if;
 select * into v_operation from public.completed_job_payment_operations where business_id=p_business_id and invoice_id=p_invoice_id and provider_account_id=p_provider_account_id and obligation_key=p_obligation_key for update;
 if found then return query select v_operation.id,v_operation.payment_id,v_operation.payment_attempt_id,v_operation.local_idempotency_key,v_operation.stripe_idempotency_key,v_operation.status,v_operation.safe_retry_until; return; end if;
 v_operation.id:=gen_random_uuid(); v_payment:=gen_random_uuid(); v_attempt:=gen_random_uuid();
 v_key:='completed-job-operation:'||v_operation.id::text;
 insert into public.payments(id,business_id,customer_id,invoice_id,job_id,provider,provider_account_id,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents)
 values(v_payment,p_business_id,p_customer_id,p_invoice_id,p_job_id,'stripe',p_provider_account_id,p_amount_cents,'pending',v_key,'card',upper(p_currency),0);
 insert into public.payment_attempts(id,business_id,invoice_id,payment_id,payment_method_id,attempt_number,idempotency_key,status)
 values(v_attempt,p_business_id,p_invoice_id,v_payment,p_payment_method_id,1,v_key,'pending');
 insert into public.completed_job_payment_operations(id,business_id,job_id,invoice_id,provider_account_id,obligation_key,payment_id,payment_attempt_id,local_idempotency_key,stripe_idempotency_key)
 values(v_operation.id,p_business_id,p_job_id,p_invoice_id,p_provider_account_id,p_obligation_key,v_payment,v_attempt,v_key,v_key);
 return query select v_operation.id,v_payment,v_attempt,v_key,v_key,'ready'::text,now()+interval '24 hours';
end $$;

create or replace function public.quarantine_completed_job_payment_operation(p_payment_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 update public.completed_job_payment_operations set status='quarantined',quarantine_reason=left(coalesce(p_reason,'ambiguous_provider_outcome'),1000),updated_at=now()
 where payment_id=p_payment_id and status in ('ready','provider_pending');
end $$;

create or replace function public.resolve_completed_job_payment_operation(p_payment_id uuid,p_payment_intent_id text,p_evidence jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 update public.completed_job_payment_operations set status='resolved',provider_payment_intent_id=coalesce(p_payment_intent_id,provider_payment_intent_id),reconciliation_evidence=coalesce(p_evidence,'{}'::jsonb),resolved_at=now(),updated_at=now()
 where payment_id=p_payment_id;
end $$;
revoke all on function public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text),public.quarantine_completed_job_payment_operation(uuid,text),public.resolve_completed_job_payment_operation(uuid,text,jsonb) from public,authenticated;
grant execute on function public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text),public.quarantine_completed_job_payment_operation(uuid,text),public.resolve_completed_job_payment_operation(uuid,text,jsonb) to service_role;
commit;
