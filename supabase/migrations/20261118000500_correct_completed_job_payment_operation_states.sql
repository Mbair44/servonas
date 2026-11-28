begin;
alter table public.completed_job_payment_operations drop constraint if exists completed_job_payment_operations_status_check;
alter table public.completed_job_payment_operations add constraint completed_job_payment_operations_status_check check(status in ('ready','provider_pending','processing','requires_action','succeeded','failed','canceled','quarantined'));
create or replace function public.resolve_completed_job_payment_operation(p_payment_id uuid,p_payment_intent_id text,p_status text,p_evidence jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 if p_status not in ('succeeded','failed','canceled','processing','requires_action') then raise exception 'Unsupported provider payment status' using errcode='22023'; end if;
 update public.completed_job_payment_operations set status=p_status,provider_payment_intent_id=coalesce(p_payment_intent_id,provider_payment_intent_id),reconciliation_evidence=coalesce(p_evidence,'{}'::jsonb),resolved_at=case when p_status in ('succeeded','failed','canceled') then now() else null end,updated_at=now()
 where payment_id=p_payment_id;
end $$;
revoke all on function public.resolve_completed_job_payment_operation(uuid,text,text,jsonb) from public,authenticated;
grant execute on function public.resolve_completed_job_payment_operation(uuid,text,text,jsonb) to service_role;
commit;
