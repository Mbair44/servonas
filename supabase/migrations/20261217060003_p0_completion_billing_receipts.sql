-- Capture future completions in the same transaction as the job status change.
-- Unfinished receipts require authorized review. No scheduled worker is enabled.
begin;
create table public.p0_completion_billing_receipts(
 business_id uuid not null,job_id uuid not null,created_at timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','processing','finished','attention')),
 collection_mode text check(collection_mode in ('charge','defer','default')),
 outcome text,updated_at timestamptz not null default now(),
 primary key(business_id,job_id),foreign key(business_id,job_id) references public.jobs(business_id,id)
);
alter table public.p0_completion_billing_receipts enable row level security;
revoke all on public.p0_completion_billing_receipts from public,anon,authenticated;
grant select,insert,update on public.p0_completion_billing_receipts to service_role;
create function public.capture_p0_completion_billing() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.status='completed' and (tg_op='INSERT' or old.status is distinct from new.status) then
  insert into public.p0_completion_billing_receipts(business_id,job_id) values(new.business_id,new.id)
  on conflict(business_id,job_id) do nothing;
 end if;
 return new;
end $$;
create trigger p0_capture_completion_billing after insert or update of status on public.jobs
 for each row execute function public.capture_p0_completion_billing();
create function public.claim_p0_completion_billing(p_job uuid,p_mode text)
returns text language plpgsql security definer set search_path=public as $$
declare r public.p0_completion_billing_receipts;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if p_mode not in ('charge','defer','default') or p_mode is null then raise exception 'Invalid collection mode' using errcode='22023'; end if;
 select * into r from public.p0_completion_billing_receipts where job_id=p_job for update;
 if not found then return 'legacy'; end if;
 if r.state<>'pending' then return r.state; end if;
 update public.p0_completion_billing_receipts set state='processing',collection_mode=p_mode,updated_at=now()
  where business_id=r.business_id and job_id=p_job;
 return 'claimed';
end $$;
create function public.finish_p0_completion_billing(p_job uuid,p_outcome text,p_attention boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 update public.p0_completion_billing_receipts set state=case when p_attention then 'attention' else 'finished' end,
  outcome=left(p_outcome,200),updated_at=now() where job_id=p_job and state='processing';
end $$;
revoke all on function public.capture_p0_completion_billing(),public.claim_p0_completion_billing(uuid,text),public.finish_p0_completion_billing(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.claim_p0_completion_billing(uuid,text),public.finish_p0_completion_billing(uuid,text,boolean) to service_role;
commit;
