-- Durable account creation reservation. Existing account associations are never migrated.
begin;
alter table public.business_payment_accounts add column if not exists requirements_pending_verification text[] not null default '{}';
create table public.stripe_connect_reservations (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 reservation_id uuid not null unique default gen_random_uuid(),
 request_payload jsonb not null, created_at timestamptz not null default now(),
 provider_account_id text unique
);
alter table public.stripe_connect_reservations enable row level security;
revoke all on public.stripe_connect_reservations from public,anon,authenticated;
grant select on public.stripe_connect_reservations to service_role;
create function public.reserve_stripe_connect(p_business uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.businesses; r public.stripe_connect_reservations; existing text;
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business
  and user_id=auth.uid() and role in ('owner','admin')) then raise exception 'Access denied' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text,3401));
 select provider_account_id into existing from public.business_payment_accounts where business_id=p_business and provider='stripe';
 if existing is not null then return jsonb_build_object('account_id',existing); end if;
 select * into b from public.businesses where id=p_business and is_deleted=false;
 if not found or upper(b.country) is distinct from 'US' then raise exception 'Country requires support review' using errcode='22023'; end if;
 insert into public.stripe_connect_reservations(business_id,request_payload)
 values(p_business,jsonb_build_object('country','US','email',b.email,'name',coalesce(nullif(b.display_name,''),b.name)))
 on conflict(business_id) do nothing;
 select * into r from public.stripe_connect_reservations where business_id=p_business;
 if r.provider_account_id is not null then
  raise exception 'Disconnected account requires support reconciliation' using errcode='55000'; end if;
 if r.created_at<now()-interval '23 hours' and r.provider_account_id is null then
  raise exception 'Account creation requires support reconciliation' using errcode='55000'; end if;
 return jsonb_build_object('reservation_id',r.reservation_id,'payload',r.request_payload,'account_id',r.provider_account_id);
end $$;
revoke all on function public.reserve_stripe_connect(uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_stripe_connect(uuid) to authenticated;
create function public.finalize_stripe_connect(p_business uuid,p_reservation uuid,p_account text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.stripe_connect_reservations; existing text;
begin
 if p_account is null or p_account !~ '^acct_[A-Za-z0-9]+$' then raise exception 'Invalid account' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text,3401));
 select * into r from public.stripe_connect_reservations where business_id=p_business and reservation_id=p_reservation for update;
 if not found or (r.provider_account_id is not null and r.provider_account_id<>p_account) then raise exception 'Reservation mismatch' using errcode='42501'; end if;
 select provider_account_id into existing from public.business_payment_accounts where business_id=p_business and provider='stripe' for update;
 if existing is not null and existing<>p_account then raise exception 'Account association conflict' using errcode='23505'; end if;
 if existing is null then
  insert into public.business_payment_accounts(business_id,provider,provider_account_id,account_type)
   values(p_business,'stripe',p_account,'express')
   on conflict(business_id,provider) do update set provider_account_id=excluded.provider_account_id,account_type='express',disconnected_at=null
   where public.business_payment_accounts.provider_account_id is null;
  if not found then raise exception 'Account association conflict' using errcode='23505'; end if;
 end if;
 update public.stripe_connect_reservations set provider_account_id=p_account where business_id=p_business;
end $$;
revoke all on function public.finalize_stripe_connect(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.finalize_stripe_connect(uuid,uuid,text) to service_role;

-- Lease account.updated events so failed deliveries can be retried safely.
create function public.claim_stripe_account_event(p_event text,p_account text,p_hash text) returns text
language plpgsql security definer set search_path='' as $$
declare s text;
begin
 insert into public.payment_webhook_events(provider,provider_event_id,provider_account_id,event_type,processing_status,attempt_count,payload_hash)
 values('stripe',p_event,p_account,'account.updated','processing',1,p_hash)
 on conflict(provider,provider_event_id) do update set processing_status='processing',attempt_count=public.payment_webhook_events.attempt_count+1,
  received_at=now(),last_error=null
 where public.payment_webhook_events.event_type='account.updated' and public.payment_webhook_events.provider_account_id=p_account
 and (public.payment_webhook_events.processing_status='failed' or
  (public.payment_webhook_events.processing_status='processing' and public.payment_webhook_events.received_at<now()-interval '5 minutes'))
 returning processing_status into s;
 if found then return 'claimed'; end if;
 select processing_status into s from public.payment_webhook_events where provider='stripe' and provider_event_id=p_event;
 return case when s in ('processed','ignored') then 'done' else 'busy' end;
end $$;
revoke all on function public.claim_stripe_account_event(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_stripe_account_event(text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
