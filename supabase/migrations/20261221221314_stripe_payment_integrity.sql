begin;

-- Provider state is writable only by the trusted reconciliation path.
drop policy if exists "owners start platform subscriptions" on public.business_platform_subscriptions;
drop policy if exists "owners update platform subscriptions" on public.business_platform_subscriptions;
revoke insert, update, delete on public.business_platform_subscriptions from public, anon, authenticated;
revoke insert, update, delete on public.business_entitlements,public.business_pricing_profiles from public, anon, authenticated;
-- The deployed helper has no caller authorization. Only trusted provisioning
-- functions may invoke it; the legacy trial helper has no supported app caller.
revoke all on function public.ensure_pilot_entitlement(uuid,uuid,text),
 public.ensure_servonas_trial(uuid,integer) from public,anon,authenticated;
grant execute on function public.ensure_pilot_entitlement(uuid,uuid,text),
 public.ensure_servonas_trial(uuid,integer) to service_role;

alter table public.business_platform_subscriptions
 add column if not exists reconciliation_version bigint not null default 0;
alter table public.stripe_subscription_event_receipts
 add column if not exists claim_token uuid,
 add column if not exists claimed_at timestamptz;

-- Repair the legacy RPC for old workers during the coordinated release.
create or replace function public.claim_stripe_subscription_event(
 p_event_id text,p_event_type text,p_business_id uuid,p_subscription_id text,p_event_created_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
declare inserted_id text; r public.stripe_subscription_event_receipts;
begin
 insert into public.stripe_subscription_event_receipts
 (event_id,event_type,business_id,subscription_id,event_created_at,processing_state)
 values(p_event_id,p_event_type,p_business_id,p_subscription_id,p_event_created_at,'processing')
 on conflict(event_id) do nothing returning event_id into inserted_id;
 if inserted_id is not null then return true; end if;
 select * into r from public.stripe_subscription_event_receipts where event_id=p_event_id for update;
 if r.processing_state in ('applied','ignored') or
  (r.processing_state='processing' and r.updated_at>now()-interval '5 minutes') then return false; end if;
 update public.stripe_subscription_event_receipts set processing_state='processing',
  attempts=attempts+1,last_error=null,updated_at=now() where event_id=p_event_id;
 return true;
end $$;

create function public.acquire_subscription_event(
 p_event_id text,p_event_type text,p_business_id uuid,p_subscription_id text,p_created timestamptz
) returns uuid language plpgsql security definer set search_path='' as $$
declare token uuid:=gen_random_uuid(); r public.stripe_subscription_event_receipts;
begin
 insert into public.stripe_subscription_event_receipts
 (event_id,event_type,business_id,subscription_id,event_created_at,processing_state,claim_token,claimed_at)
 values(p_event_id,p_event_type,p_business_id,p_subscription_id,p_created,'processing',token,now())
 on conflict(event_id) do nothing;
 if found then return token; end if;
 select * into r from public.stripe_subscription_event_receipts where event_id=p_event_id for update;
 if r.business_id is distinct from p_business_id or r.subscription_id is distinct from p_subscription_id
  or r.event_type is distinct from p_event_type then raise exception 'Receipt identity mismatch'; end if;
 if r.processing_state in ('applied','ignored') or
  (r.processing_state='processing' and coalesce(r.claimed_at,r.updated_at)>now()-interval '5 minutes')
  then return null; end if;
 update public.stripe_subscription_event_receipts set processing_state='processing',claim_token=token,
  claimed_at=now(),attempts=attempts+1,last_error=null,updated_at=now() where event_id=p_event_id;
 return token;
end $$;

create function public.fail_subscription_event(p_event_id text,p_token uuid)
returns void language sql security definer set search_path='' as $$
 update public.stripe_subscription_event_receipts set processing_state='failed',last_error='reconciliation_failed',
 claim_token=null,updated_at=now() where event_id=p_event_id and claim_token=p_token and processing_state='processing';
$$;

-- Snapshot is supplied only by the platform's server after retrieving Stripe objects.
-- The version is read before that retrieval; a competing writer forces a fresh retrieval.
create function public.reconcile_servonas_subscription(
 p_business uuid,p_expected_version bigint,p_snapshot jsonb,p_event_id text default null,p_token uuid default null
) returns text language plpgsql security definer set search_path='' as $$
declare s public.business_platform_subscriptions; e public.business_entitlements;
 a public.subscription_checkout_attempts; plan text; sub text:=p_snapshot->>'subscription';
 customer text:=p_snapshot->>'customer'; price text:=p_snapshot->>'price';
 state text:=p_snapshot->>'status'; sess text:=p_snapshot->>'session';
 paid boolean:=coalesce((p_snapshot->>'paidVerified')::boolean,false);
 trial boolean:=coalesce((p_snapshot->>'trialVerified')::boolean,false);
 protected boolean:=false; changed boolean:=false; fallback_id uuid; r public.stripe_subscription_event_receipts; t timestamptz:=now();
begin
 if sub is null or customer is null or price is null or state not in
 ('active','trialing','past_due','paused','canceled','unpaid','incomplete','incomplete_expired') then
  raise exception 'Invalid subscription snapshot' using errcode='22023'; end if;
 perform 1 from public.businesses where id=p_business and is_deleted=false for update;
 if not found then raise exception 'Workspace unavailable'; end if;
 select * into s from public.business_platform_subscriptions where business_id=p_business for update;
 if not found or s.reconciliation_version<>p_expected_version then
  raise exception 'Retry fresh Stripe snapshot' using errcode='40001'; end if;
 if s.stripe_customer_id is distinct from customer or
  (s.stripe_subscription_id is not null and s.stripe_subscription_id<>sub) then
  raise exception 'Subscription ownership mismatch' using errcode='42501'; end if;
 if p_event_id is not null then
  select * into r from public.stripe_subscription_event_receipts where event_id=p_event_id for update;
  if not found or r.business_id is distinct from p_business or r.subscription_id is distinct from sub
   or r.claim_token is distinct from p_token or r.processing_state<>'processing' then
   raise exception 'Receipt lease mismatch' using errcode='42501'; end if;
 end if;
 select plan_key into plan from public.servonas_subscription_plan_prices where stripe_price_id=price and active;
 if plan is null then raise exception 'Unmapped Stripe price'; end if;
 select * into a from public.subscription_checkout_attempts where business_id=p_business;
 if s.stripe_subscription_id is null and
  (a.attempt_id is null or a.state<>'open' or a.session_id is distinct from sess
   or s.stripe_checkout_session_id is distinct from sess or a.plan_key<>plan or a.payload->>'priceId' is distinct from price)
 then raise exception 'Verified checkout association required' using errcode='42501'; end if;
 if s.stripe_subscription_id is null and
  not ((state='active' and paid) or (state='trialing' and trial))
 then raise exception 'Verified initial payment or trial required' using errcode='42501'; end if;
 -- Never promote a manual, pilot, internal or suspended grant.
 select * into e from public.business_entitlements where business_id=p_business and
  ((source='system' and entitlement_key='starter' and metadata->>'provisioned_by'='self_service')
   or (source='billing_sync' and metadata->>'stripe_subscription_id'=sub))
  and status in ('active','grace_period','expired') order by starts_at desc limit 1 for update;
 protected:=exists(select 1 from public.business_entitlements where business_id=p_business and
  (status='suspended' or (e.id is not null and id<>e.id and status in ('active','grace_period','scheduled'))));
 if e.id is not null and not protected then
  if state='active' and not paid then raise exception 'Paid invoice verification required'; end if;
  if state='trialing' and not trial then raise exception 'Approved trial verification required'; end if;
  if state in ('active','trialing') then
   if exists(select 1 from public.business_pricing_profiles where business_id=p_business and rollout_enabled
    and plan_key not in ('starter','growth','scale')) then raise exception 'Legacy profile protected'; end if;
   insert into public.business_pricing_profiles(business_id,plan_key,rollout_enabled,billing_anchor_at,legacy_pricing_preserved)
    values(p_business,plan,true,e.starts_at,false)
    on conflict(business_id) do update set plan_key=excluded.plan_key,rollout_enabled=true,
     billing_anchor_at=coalesce(public.business_pricing_profiles.billing_anchor_at,excluded.billing_anchor_at),
     legacy_pricing_preserved=false,updated_at=t;
   update public.business_entitlements set entitlement_key=plan,status='active',source='billing_sync',
    ends_at=null,grace_period_ends_at=null,metadata=metadata||jsonb_build_object('stripe_subscription_id',sub,
    'stripe_subscription_status',state),version=version+1,updated_at=t where id=e.id
    and (entitlement_key,status,source,ends_at,grace_period_ends_at)
      is distinct from (plan,'active'::text,'billing_sync'::text,null::timestamptz,null::timestamptz);
   changed:=found;
  elsif e.source='billing_sync' and state='past_due' then
   update public.business_entitlements set status='grace_period',
    ends_at=coalesce(ends_at,t),grace_period_ends_at=coalesce(grace_period_ends_at,t+interval '7 days'),
    version=version+1,updated_at=t where id=e.id and status<>'grace_period';
   changed:=found;
  elsif e.source='billing_sync' then
   update public.business_entitlements set status='expired',ends_at=greatest(t,starts_at+interval '1 microsecond'),
    grace_period_ends_at=null,version=version+1,updated_at=t where id=e.id and status<>'expired';
   changed:=found;
   -- A canceled self-service subscription returns to free access without
   -- changing any legacy, manual or suspended grant.
   if state='canceled' then
    insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata)
     values(p_business,'starter','active','system',
      jsonb_build_object('provisioned_by','self_service','previous_subscription_id',sub))
     returning id into fallback_id;
    update public.business_pricing_profiles set plan_key='starter',updated_at=t
     where business_id=p_business and rollout_enabled and plan_key in ('growth','scale');
    insert into public.business_entitlement_audit_events
     (business_id,entitlement_id,event_type,entitlement_key,status,metadata)
     values(p_business,fallback_id,'subscription_starter_restored','starter','active',
      jsonb_build_object('stripe_subscription_id',sub));
   end if;
  end if;
 end if;
 if changed then
  insert into public.business_entitlement_audit_events
   (business_id,entitlement_id,event_type,entitlement_key,status,metadata)
   select p_business,id,'subscription_reconciled',entitlement_key,status,
    jsonb_build_object('stripe_subscription_id',sub,'stripe_status',state,'previous_key',e.entitlement_key,'previous_status',e.status)
   from public.business_entitlements where id=e.id;
 end if;
 update public.business_platform_subscriptions set stripe_subscription_id=sub,stripe_price_id=price,plan_key=plan,
  status=state,trial_ends_at=(p_snapshot->>'trialEnd')::timestamptz,
  current_period_ends_at=(p_snapshot->>'periodEnd')::timestamptz,
  cancel_at_period_end=coalesce((p_snapshot->>'cancelAtPeriodEnd')::boolean,false),
  stripe_last_event_created_at=greatest(stripe_last_event_created_at,(p_snapshot->>'eventCreatedAt')::timestamptz),
  reconciliation_version=reconciliation_version+1,updated_at=t where business_id=p_business;
 if p_event_id is not null then
  update public.stripe_subscription_event_receipts set processing_state='applied',applied_at=t,
   claim_token=null,last_error=null,updated_at=t where event_id=p_event_id;
 end if;
 return case when protected then 'protected' when e.id is null then 'legacy_preserved' else 'reconciled' end;
end $$;


-- A canceled self-service subscription may start a new checkout. Keep its
-- history in receipts and entitlement audit records; never replace a live one.
create or replace function public.reserve_subscription_checkout(p_business uuid,p_plan text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.subscription_checkout_attempts; s public.business_platform_subscriptions;
begin
 if p_plan not in ('growth','scale') then raise exception 'Invalid plan'; end if;
 perform 1 from public.businesses where id=p_business and is_deleted=false for update;
 if not found then raise exception 'Workspace not found' using errcode='P0002'; end if;
 select * into s from public.business_platform_subscriptions where business_id=p_business for update;
 if s.stripe_subscription_id is not null then
  if s.status not in ('canceled','incomplete_expired') or not exists(
   select 1 from public.business_entitlements where business_id=p_business and source='system'
    and entitlement_key='starter' and status='active' and metadata->>'provisioned_by'='self_service'
    and metadata->>'previous_subscription_id'=s.stripe_subscription_id
  ) then raise exception 'Manage existing subscription' using errcode='55000'; end if;
  update public.business_platform_subscriptions set stripe_subscription_id=null,stripe_price_id=null,
   stripe_checkout_session_id=null,plan_key=null,status='checkout_pending',
   reconciliation_version=reconciliation_version+1,updated_at=now() where business_id=p_business;
  update public.subscription_checkout_attempts set state='expired' where business_id=p_business;
 end if;
 select * into a from public.subscription_checkout_attempts where business_id=p_business;
 if found and a.state<>'expired' then
  if a.state='pending' and a.created_at<now()-interval '23 hours' then raise exception 'Checkout needs reconciliation'; end if;
  return to_jsonb(a);
 end if;
 insert into public.subscription_checkout_attempts(business_id,plan_key,payload) values(p_business,p_plan,p_payload)
 on conflict(business_id) do update set attempt_id=excluded.attempt_id,plan_key=excluded.plan_key,payload=excluded.payload,
  session_id=null,state='pending',created_at=now() returning * into a;
 return to_jsonb(a);
end $$;
revoke all on function public.reserve_subscription_checkout(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_subscription_checkout(uuid,text,jsonb) to service_role;

revoke all on function public.acquire_subscription_event(text,text,uuid,text,timestamptz),
 public.fail_subscription_event(text,uuid),public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid),
 public.claim_stripe_subscription_event(text,text,uuid,text,timestamptz)
 from public,anon,authenticated;
grant execute on function public.acquire_subscription_event(text,text,uuid,text,timestamptz),
 public.fail_subscription_event(text,uuid),public.reconcile_servonas_subscription(uuid,bigint,jsonb,text,uuid),
 public.claim_stripe_subscription_event(text,text,uuid,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
