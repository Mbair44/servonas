begin;

-- Preserve the Phase C overlay. Resolve only expired, explicitly identified
-- lifecycle grants to Starter; never rewrite legacy rows or pricing.
alter function public.p0_base_entitlement_plan(uuid) rename to p0_previous_entitlement_plan;
create function public.p0_base_entitlement_plan(b uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare e public.business_entitlements; s public.business_platform_subscriptions; fallback boolean:=false;
begin
 if exists(select 1 from public.business_entitlements where business_id=b and status='suspended') then return null; end if;
 select * into e from public.business_entitlements where business_id=b
  and status in ('active','grace_period','scheduled','expired')
  order by (status in ('active','grace_period')) desc,starts_at desc,created_at desc limit 1;
 if not found then return null; end if;
 if e.source='pilot' and e.entitlement_key='pilot' and e.ends_at is not null and e.ends_at<=now()
   and (e.grace_period_ends_at is null or e.grace_period_ends_at<=now())
   and not exists(select 1 from public.platform_business_owner_setups where business_id=b and customer_type='internal_test')
 then return 'starter'; end if;
 if e.source='billing_sync' and e.metadata->>'stripe_subscription_id' is not null then
  select * into s from public.business_platform_subscriptions where business_id=b;
  if found and s.stripe_subscription_id=e.metadata->>'stripe_subscription_id' then
   fallback:=(s.status='trialing' and s.trial_ends_at is not null and s.trial_ends_at<=now())
    or (e.status='grace_period' and e.grace_period_ends_at is not null and e.grace_period_ends_at<=now())
    or (e.status='expired' and s.status in ('canceled','incomplete_expired','unpaid','paused'));
   if fallback then return 'starter'; end if;
  end if;
 end if;
 return public.p0_previous_entitlement_plan(b);
end $$;
revoke all on function public.p0_base_entitlement_plan(uuid),public.p0_previous_entitlement_plan(uuid)
 from public,anon,authenticated,service_role;

-- The existing public service-only wrapper calls this function. All changes
-- remain in the same transaction as receipt completion and billing updates.
create or replace function public.p0_reconcile_subscription_base(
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
   -- Reuse only historical billing-owned rows when a plan is revisited.
   -- Keep the previous row and its audit history instead of violating the
   -- existing unique business/plan key.
   if exists(select 1 from public.business_entitlements where business_id=p_business and entitlement_key=plan and id<>e.id) then
    if not exists(select 1 from public.business_entitlements where business_id=p_business and entitlement_key=plan
      and id<>e.id and source='billing_sync' and status in ('expired','superseded','canceled')) then
     raise exception 'Existing entitlement protected' using errcode='42501'; end if;
    insert into public.business_entitlement_audit_events(business_id,entitlement_id,event_type,entitlement_key,status,metadata)
    values(p_business,e.id,'subscription_plan_superseded',e.entitlement_key,'superseded',
      jsonb_build_object('previous_status',e.status,'next_plan',plan,'subscription',sub));
    update public.business_entitlements set status='superseded',grace_period_ends_at=null,
      ends_at=greatest(t,starts_at+interval '1 microsecond'),version=version+1,updated_at=t where id=e.id;
    select * into e from public.business_entitlements where business_id=p_business and entitlement_key=plan for update;
   end if;
   if state='trialing' and ((p_snapshot->>'trialEnd') is null or (p_snapshot->>'trialEnd')::timestamptz<=t) then
    raise exception 'Trial has expired' using errcode='42501'; end if;
   if exists(select 1 from public.business_pricing_profiles where business_id=p_business and rollout_enabled
    and plan_key not in ('starter','growth','scale')) then raise exception 'Legacy profile protected'; end if;
   insert into public.business_pricing_profiles(business_id,plan_key,rollout_enabled,billing_anchor_at,legacy_pricing_preserved)
    values(p_business,plan,true,e.starts_at,false)
    on conflict(business_id) do update set plan_key=excluded.plan_key,rollout_enabled=true,
     billing_anchor_at=coalesce(public.business_pricing_profiles.billing_anchor_at,excluded.billing_anchor_at),
     legacy_pricing_preserved=false,updated_at=t;
   update public.business_entitlements set entitlement_key=plan,status='active',source='billing_sync',
    ends_at=case when state='trialing' then (p_snapshot->>'trialEnd')::timestamptz else null end,grace_period_ends_at=null,metadata=metadata||jsonb_build_object('stripe_subscription_id',sub,
    'stripe_subscription_status',state),version=version+1,updated_at=t where id=e.id
    and (entitlement_key,status,source,ends_at,grace_period_ends_at)
      is distinct from (plan,'active'::text,'billing_sync'::text,case when state='trialing' then (p_snapshot->>'trialEnd')::timestamptz else null end,null::timestamptz);
   changed:=found;
  elsif e.source='billing_sync' and state='past_due' then
   update public.business_entitlements set status='grace_period',
    ends_at=greatest(t,starts_at+interval '1 microsecond'),
    grace_period_ends_at=greatest(t,starts_at+interval '1 microsecond')+interval '7 days',
    version=version+1,updated_at=t where id=e.id and status<>'grace_period';
   changed:=found;
  elsif e.source='billing_sync' then
   update public.business_entitlements set status='expired',ends_at=greatest(t,starts_at+interval '1 microsecond'),
    grace_period_ends_at=null,version=version+1,updated_at=t where id=e.id and status<>'expired';
   changed:=found;
   -- A canceled self-service subscription returns to free access without
   -- changing any legacy, manual or suspended grant.
   if state='canceled' then
    select id into fallback_id from public.business_entitlements where business_id=p_business and entitlement_key='starter' for update;
    if found then
     if not exists(select 1 from public.business_entitlements where id=fallback_id and source='system'
       and metadata->>'provisioned_by'='self_service' and status in ('superseded','expired','canceled')) then
      raise exception 'Existing Starter entitlement protected' using errcode='42501'; end if;
     update public.business_entitlements set status='active',starts_at=t,ends_at=null,grace_period_ends_at=null,
      metadata=metadata||jsonb_build_object('previous_subscription_id',sub),version=version+1,updated_at=t where id=fallback_id;
    else
     insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata)
      values(p_business,'starter','active','system',
       jsonb_build_object('provisioned_by','self_service','previous_subscription_id',sub))
      returning id into fallback_id;
    end if;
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


revoke all on function public.p0_reconcile_subscription_base(uuid,bigint,jsonb,text,uuid)
 from public,anon,authenticated,service_role;
create or replace function public.claim_manual_booking_allowance(p_business_id uuid,p_request_key text,p_actor_user_id uuid)
returns table(allowed boolean,usage_id uuid,remaining integer,reason text)
language plpgsql security definer set search_path='' as $$
declare plan text; anchor timestamptz; cycle_start timestamptz; used_count integer;
 existing public.manual_booking_usage_ledger; new_id uuid; profile public.business_pricing_profiles;
begin
 if p_request_key is null or length(btrim(p_request_key)) not between 1 and 200 then
  raise exception 'Invalid request key' using errcode='22023'; end if;
 perform 1 from public.businesses where id=p_business_id and is_deleted=false for update;
 if not found then raise exception 'Business not found' using errcode='P0002'; end if;
 plan:=public.p0_effective_entitlement_plan(p_business_id);
 if plan is null then return query select false,null::uuid,0,'entitlement_inactive'; return; end if;
 select * into profile from public.business_pricing_profiles where business_id=p_business_id;
 -- Preserve the existing metered arrangement for a grandfathered pilot if configured.
 if plan in ('growth','scale') or
    (plan='pilot' and not coalesce(profile.rollout_enabled and profile.plan_key='starter',false))
 then return query select true,null::uuid,null::integer,'unmetered'; return; end if;
 anchor:=case when profile.rollout_enabled then profile.billing_anchor_at else null end;
 if anchor is null then
  select starts_at into anchor from public.business_entitlements where business_id=p_business_id
   and (status in ('active','grace_period','scheduled') or
    (status='expired' and source in ('pilot','billing_sync')))
   order by (status in ('active','grace_period','scheduled')) desc,starts_at desc limit 1;
 end if;
 if anchor is null then raise exception 'Starter billing cycle is unavailable' using errcode='55000'; end if;
 select cycle_starts_at into cycle_start from public.pricing_billing_cycle_bounds(anchor,now());
 select count(*)::integer into used_count from public.manual_booking_usage_ledger
  where business_id=p_business_id and cycle_starts_at=cycle_start and state in ('reserved','consumed');
 select * into existing from public.manual_booking_usage_ledger
  where business_id=p_business_id and request_key=p_request_key;
 if found and existing.state in ('reserved','consumed') then
  return query select true,existing.id,greatest(0,10-used_count),'idempotent'; return; end if;
 if used_count>=10 then return query select false,null::uuid,0,'limit_reached'; return; end if;
 if existing.id is not null then
  update public.manual_booking_usage_ledger set state='reserved',cycle_starts_at=cycle_start,finalized_at=null where id=existing.id;
  return query select true,existing.id,9-used_count,'reserved'; return; end if;
 insert into public.manual_booking_usage_ledger(business_id,cycle_starts_at,request_key,actor_user_id,origin,state)
 values(p_business_id,cycle_start,p_request_key,p_actor_user_id,'staff_manual','reserved') returning id into new_id;
 return query select true,new_id,9-used_count,'reserved';
end $$;
revoke all on function public.claim_manual_booking_allowance(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_manual_booking_allowance(uuid,text,uuid) to service_role;

notify pgrst,'reload schema';
commit;
