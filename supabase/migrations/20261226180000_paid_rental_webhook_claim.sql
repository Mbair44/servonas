-- Local proposal for the paid-rental handler. Requires the approved P0 schema.
begin;
create function public.claim_paid_rental_event(
 p_event text,p_account text,p_type text,p_hash text,p_booking uuid
) returns table(event_id uuid,claim_token uuid,disposition text)
language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.payment_webhook_events; tok uuid:=gen_random_uuid(); tenant uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if p_event is null or p_event !~ '^evt_[A-Za-z0-9]+$' or p_hash is null
  or p_hash !~ '^[a-f0-9]{64}$' or p_type is null or p_type not in ('checkout.session.completed','checkout.session.async_payment_succeeded')
  or (p_account is not null and p_account !~ '^acct_[A-Za-z0-9]+$')
 then raise exception 'Invalid event identity' using errcode='22023'; end if;
 select business_id into tenant from public.bookings where id=p_booking;
 if not found then raise exception 'Booking not found' using errcode='42501'; end if;
 insert into public.payment_webhook_events(provider,provider_event_id,provider_account_id,event_type,
  processing_status,attempt_count,payload_hash,safe_metadata)
 values('stripe',p_event,p_account,p_type,'pending',0,p_hash,
  jsonb_build_object('booking_id',p_booking,'business_id',tenant,'workflow','rental_booking'))
 on conflict(provider,provider_event_id) do nothing;
 select * into strict e from public.payment_webhook_events where provider='stripe' and provider_event_id=p_event for update;
 if e.provider_account_id is distinct from p_account or e.event_type is distinct from p_type
  or e.payload_hash is distinct from p_hash or e.safe_metadata->>'booking_id' is distinct from p_booking::text
  or (e.safe_metadata->>'business_id' is not null and e.safe_metadata->>'business_id'<>tenant::text)
 then raise exception 'Webhook identity mismatch' using errcode='42501'; end if;
 if e.processing_status in ('processed','ignored') then return query select e.id,null::uuid,'done'::text; return; end if;
 -- Expired or legacy processing claims require independent review.
 if e.processing_status in ('processing','failed') then return query select e.id,null::uuid,'busy'::text; return; end if;
 if e.processing_status <> 'pending' then return query select e.id,null::uuid,'busy'::text; return; end if;
 update public.payment_webhook_events set processing_status='processing',processing_token=tok,
  processing_until=now()+interval '5 minutes',attempt_count=attempt_count+1,last_error=null where id=e.id;
 return query select e.id,tok,'claimed'::text;
end $$;
revoke all on function public.claim_paid_rental_event(text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_paid_rental_event(text,text,text,text,uuid) to service_role;
-- Operator-only requeue after independent provider/ledger reconciliation.
-- The caller must first prove no handler remains active and that replay is safe.
create table public.paid_rental_webhook_reviews (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.payment_webhook_events(id),
 prior_token uuid, evidence_ref text not null check(length(btrim(evidence_ref))>0),
 reviewed_by name not null default session_user, reviewed_at timestamptz not null default now()
);
alter table public.paid_rental_webhook_reviews enable row level security;
revoke all on public.paid_rental_webhook_reviews from public,anon,authenticated,service_role;
create function public.release_paid_rental_after_review(p_id uuid,p_token uuid,p_evidence text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare e public.payment_webhook_events;
begin
 if nullif(btrim(p_evidence),'') is null then raise exception 'Evidence reference required'; end if;
 select * into e from public.payment_webhook_events where id=p_id for update;
 if not found or e.provider<>'stripe' or e.processing_token is distinct from p_token
  or e.processing_status not in ('failed','processing') then return false; end if;
 insert into public.paid_rental_webhook_reviews(event_id,prior_token,evidence_ref) values(p_id,p_token,p_evidence);
 update public.payment_webhook_events set processing_status='pending',processing_token=null,processing_until=null
 where id=p_id;
 return true;
end $$;
revoke all on function public.release_paid_rental_after_review(uuid,uuid,text) from public,anon,authenticated,service_role;
commit;
