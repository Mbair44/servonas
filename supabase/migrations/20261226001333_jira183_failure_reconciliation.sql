begin;
-- Additional provider evidence remains attached to the immutable attempt identity.
-- Existing payment and attempt columns retain their canonical meanings.
create table public.automatic_payment_failure_evidence (
 business_id uuid not null references public.businesses(id),
 payment_id uuid not null,
 attempt_id uuid not null,
 operation_id uuid not null,
 booking_id uuid,
 job_id uuid not null,
 provider_account_id text not null,
 payment_intent_id text not null,
 amount_cents bigint not null check(amount_cents>0),
 error_code text, decline_code text, network_decline_code text, reason text,
 occurred_at timestamptz, verified_at timestamptz not null default now(),
 evidence jsonb not null check(jsonb_typeof(evidence)='object'),
 primary key(business_id,attempt_id),
 foreign key(business_id,payment_id) references public.payments(business_id,id),
 foreign key(business_id,attempt_id) references public.payment_attempts(business_id,id)
);
alter table public.automatic_payment_failure_evidence enable row level security;
revoke all on public.automatic_payment_failure_evidence from public,anon,authenticated;
grant select,insert on public.automatic_payment_failure_evidence to service_role;

-- Record the original decline before retiring the intent. This does not
-- change any payment status or release any collection protection.
create function public.record_automatic_decline_evidence(
 p_business uuid,p_payment uuid,p_account text,p_intent text,
 p_error text,p_decline text,p_network text,p_reason text,p_occurred timestamptz
) returns boolean language plpgsql security definer set search_path=public as $$
declare o public.completed_job_payment_operations; p public.payments; b uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into o from public.completed_job_payment_operations where business_id=p_business and payment_id=p_payment;
 if not found or o.provider_account_id is distinct from p_account or nullif(p_intent,'') is null then
  raise exception 'Operation mismatch' using errcode='42501'; end if;
 select * into p from public.payments where business_id=p_business and id=p_payment;
 if not found or p.provider_account_id is distinct from p_account or p.provider<>'stripe'
  or (p.provider_payment_intent_id is not null and p.provider_payment_intent_id<>p_intent)
  or (o.provider_payment_intent_id is not null and o.provider_payment_intent_id<>p_intent) then return false; end if;
 select id into b from public.bookings where business_id=p_business and job_id=o.job_id order by created_at desc limit 1;
 insert into public.automatic_payment_failure_evidence
 (business_id,payment_id,attempt_id,operation_id,booking_id,job_id,provider_account_id,payment_intent_id,
 amount_cents,error_code,decline_code,network_decline_code,reason,occurred_at,evidence)
 values(p_business,p_payment,o.payment_attempt_id,o.id,b,o.job_id,p_account,p_intent,p.amount_cents,
 p_error,p_decline,p_network,p_reason,p_occurred,'{"source":"connected_account_retrieval","provider_status":"requires_payment_method"}')
 on conflict(business_id,attempt_id) do nothing;
 if not exists(select 1 from public.automatic_payment_failure_evidence where business_id=p_business
  and attempt_id=o.payment_attempt_id and payment_intent_id=p_intent) then return false; end if;
 return true;
end $$;
revoke all on function public.record_automatic_decline_evidence(uuid,uuid,text,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_automatic_decline_evidence(uuid,uuid,text,text,text,text,text,text,timestamptz) to service_role;

-- Trusted server supplies evidence only after connected-account retrieval and
-- confirmed cancellation of the operation-owned intent. Never accepts a timeout.
create function public.reconcile_retired_automatic_payment(
 p_business uuid,p_payment uuid,p_account text,p_intent text,
 p_error text,p_decline text,p_network text,p_reason text,p_occurred timestamptz,
 p_evidence jsonb,p_actor uuid default null
) returns boolean language plpgsql security definer set search_path=public as $$
declare o public.completed_job_payment_operations; p public.payments; a public.payment_attempts; b uuid; terminal_status text;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if nullif(p_intent,'') is null or p_evidence->>'provider_status' is distinct from 'canceled'
  or p_evidence->>'source' is distinct from 'connected_account_retrieval' then
  raise exception 'Verified canceled intent required' using errcode='22023';
 end if;
 select * into o from public.completed_job_payment_operations where business_id=p_business and payment_id=p_payment;
 if not found or o.provider_account_id is distinct from p_account then raise exception 'Operation mismatch' using errcode='42501'; end if;
 select id into b from public.bookings where business_id=p_business and job_id=o.job_id order by created_at desc limit 1;
 if b is not null then perform public.lock_booking_financial_operations(p_business,b); end if;
 select * into o from public.completed_job_payment_operations where business_id=p_business and payment_id=p_payment for update;
 select * into p from public.payments where business_id=p_business and id=p_payment for update;
 select * into a from public.payment_attempts where business_id=p_business and id=o.payment_attempt_id and payment_id=p_payment for update;
 if not found or p.provider_account_id is distinct from p_account or p.provider<>'stripe'
  or (p.provider_payment_intent_id is not null and p.provider_payment_intent_id<>p_intent)
  or (o.provider_payment_intent_id is not null and o.provider_payment_intent_id<>p_intent)
  or (a.provider_payment_intent_id is not null and a.provider_payment_intent_id<>p_intent)
  or o.status='succeeded' or p.status not in ('pending','processing','requires_action','failed','canceled') then return false; end if;
 if o.status not in ('provider_pending','processing','requires_action','quarantined','failed','canceled') then return false; end if;
 insert into public.automatic_payment_failure_evidence
 (business_id,payment_id,attempt_id,operation_id,booking_id,job_id,provider_account_id,payment_intent_id,
 amount_cents,error_code,decline_code,network_decline_code,reason,occurred_at,evidence)
 values(p_business,p_payment,a.id,o.id,b,o.job_id,p_account,p_intent,p.amount_cents,p_error,p_decline,p_network,p_reason,p_occurred,p_evidence)
 on conflict(business_id,attempt_id) do nothing;
 if not exists(select 1 from public.automatic_payment_failure_evidence where business_id=p_business
  and attempt_id=a.id and payment_intent_id=p_intent) then return false; end if;
 update public.automatic_payment_failure_evidence set occurred_at=coalesce(occurred_at,p_occurred)
 where business_id=p_business and attempt_id=a.id;
 select error_code,decline_code,network_decline_code,reason,occurred_at
 into p_error,p_decline,p_network,p_reason,p_occurred
 from public.automatic_payment_failure_evidence where business_id=p_business and attempt_id=a.id;
 select case when evidence->>'provider_status'='requires_payment_method' then 'failed'
  else 'canceled' end into terminal_status from public.automatic_payment_failure_evidence
  where business_id=p_business and attempt_id=a.id;
 update public.payments set status=terminal_status,provider_payment_intent_id=p_intent,
 failure_code=p_error,failure_message=p_reason,failed_at=case when terminal_status='failed' then coalesce(failed_at,p_occurred) else failed_at end
 where business_id=p_business and id=p_payment;
 update public.payment_attempts set status=terminal_status,provider_payment_intent_id=p_intent,
 failure_code=p_error,failure_reason=p_reason,completed_at=coalesce(completed_at,p_occurred,now())
 where business_id=p_business and id=a.id;
 update public.completed_job_payment_operations set status=terminal_status,provider_payment_intent_id=p_intent,
 reconciliation_evidence=p_evidence,resolved_at=coalesce(resolved_at,now()),updated_at=now()
 where business_id=p_business and id=o.id;
 if p_actor is not null and o.status='quarantined' then
  insert into public.completed_job_payment_operation_audits(operation_id,business_id,actor_user_id,action,evidence)
  values(o.id,p_business,p_actor,'resolved_from_verified_provider_evidence',p_evidence);
 end if;
 return true;
end $$;
revoke all on function public.reconcile_retired_automatic_payment(uuid,uuid,text,text,text,text,text,text,timestamptz,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.reconcile_retired_automatic_payment(uuid,uuid,text,text,text,text,text,text,timestamptz,jsonb,uuid) to service_role;

-- A late webhook must not downgrade a successful or retired operation.
create or replace function public.resolve_completed_job_payment_operation(p_payment_id uuid,p_payment_intent_id text,p_status text,p_evidence jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if p_status not in ('succeeded','failed','canceled','processing','requires_action') then raise exception 'Invalid status'; end if;
 update public.completed_job_payment_operations set status=p_status,
 provider_payment_intent_id=coalesce(p_payment_intent_id,provider_payment_intent_id),
 reconciliation_evidence=coalesce(p_evidence,'{}'::jsonb),
 resolved_at=case when p_status in ('succeeded','failed','canceled') then now() else null end,updated_at=now()
 where payment_id=p_payment_id
 and (status<>'succeeded' or p_status='succeeded')
 and (not exists(select 1 from public.automatic_payment_failure_evidence e where e.payment_id=p_payment_id)
      or p_status in ('failed','canceled','succeeded'));
end $$;

-- The former evidence-only RPC could resolve a quarantine without checking
-- provider state. The authorized server action now uses verified reconciliation.
revoke execute on function public.resolve_quarantined_completed_job_payment_operation(uuid,text,jsonb) from public,anon,authenticated;

alter table public.payment_webhook_events add column processing_token uuid, add column processing_until timestamptz;
create function public.claim_invoice_webhook_event(p_event text,p_account text,p_type text,p_hash text,p_payment text)
returns table(event_id uuid,claim_token uuid,disposition text)
language plpgsql security definer set search_path=public as $$
declare e public.payment_webhook_events; tok uuid:=gen_random_uuid();
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if nullif(p_account,'') is null then raise exception 'Account required'; end if;
 insert into public.payment_webhook_events(provider,provider_event_id,provider_account_id,event_type,processing_status,attempt_count,payload_hash,safe_metadata)
 values('stripe',p_event,p_account,p_type,'pending',0,p_hash,jsonb_build_object('payment_id',p_payment))
 on conflict(provider,provider_event_id) do nothing;
 select * into e from public.payment_webhook_events where provider='stripe' and provider_event_id=p_event for update;
 if e.provider_account_id is distinct from p_account or e.event_type<>p_type or e.payload_hash<>p_hash
  or e.safe_metadata->>'payment_id' is distinct from p_payment then
  raise exception 'Webhook identity mismatch' using errcode='42501';
 end if;
 if e.processing_status in ('processed','ignored') then return query select e.id,null::uuid,'done'::text; return; end if;
 if e.processing_status='processing' and e.processing_until>now() then
  return query select e.id,null::uuid,'busy'::text; return;
 end if;
 -- Legacy processing records without a lease are immediately recoverable.
 update public.payment_webhook_events set processing_status='processing',processing_token=tok,
 processing_until=now()+interval '5 minutes',attempt_count=attempt_count+1,last_error=null where id=e.id;
 return query select e.id,tok,'claimed'::text;
end $$;
revoke all on function public.claim_invoice_webhook_event(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_invoice_webhook_event(text,text,text,text,text) to service_role;
commit;
