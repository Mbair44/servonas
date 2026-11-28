-- Platform-finance investigation and evidence-only resolution for quarantined operations.
begin;
create table public.completed_job_payment_operation_audits (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null references public.completed_job_payment_operations(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict, actor_user_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('resolved_from_verified_provider_evidence')), evidence jsonb not null check(jsonb_typeof(evidence)='object'), created_at timestamptz not null default now()
);
alter table public.completed_job_payment_operation_audits enable row level security;
revoke all on public.completed_job_payment_operation_audits from anon,authenticated;

create or replace function public.platform_finance_payment_operation(p_operation_id uuid)
returns table(operation jsonb,invoice jsonb,payment jsonb,payment_attempt jsonb)
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_servonas_platform_admin() then raise exception 'Platform finance authorization required' using errcode='42501'; end if;
 return query select to_jsonb(o),to_jsonb(i),to_jsonb(p),to_jsonb(a)
 from public.completed_job_payment_operations o join public.invoices i on i.id=o.invoice_id and i.business_id=o.business_id
 join public.payments p on p.id=o.payment_id and p.business_id=o.business_id
 join public.payment_attempts a on a.id=o.payment_attempt_id and a.business_id=o.business_id where o.id=p_operation_id;
end $$;

create or replace function public.resolve_quarantined_completed_job_payment_operation(p_operation_id uuid,p_provider_payment_intent_id text,p_evidence jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare v public.completed_job_payment_operations%rowtype;
begin
 if not public.is_servonas_platform_admin() then raise exception 'Platform finance authorization required' using errcode='42501'; end if;
 if nullif(trim(coalesce(p_provider_payment_intent_id,'')),'') is null or jsonb_typeof(coalesce(p_evidence,'{}'::jsonb))<>'object' or p_evidence='{}'::jsonb then raise exception 'Verified provider evidence is required' using errcode='22023'; end if;
 select * into v from public.completed_job_payment_operations where id=p_operation_id for update;
 if not found or v.status<>'quarantined' then raise exception 'Quarantined operation not found' using errcode='P0002'; end if;
 update public.completed_job_payment_operations set status='resolved',provider_payment_intent_id=p_provider_payment_intent_id,reconciliation_evidence=p_evidence,resolved_at=now(),updated_at=now() where id=v.id;
 insert into public.completed_job_payment_operation_audits(operation_id,business_id,actor_user_id,action,evidence) values(v.id,v.business_id,auth.uid(),'resolved_from_verified_provider_evidence',p_evidence);
end $$;
revoke all on function public.platform_finance_payment_operation(uuid),public.resolve_quarantined_completed_job_payment_operation(uuid,text,jsonb) from public;
grant execute on function public.platform_finance_payment_operation(uuid),public.resolve_quarantined_completed_job_payment_operation(uuid,text,jsonb) to authenticated;
commit;
