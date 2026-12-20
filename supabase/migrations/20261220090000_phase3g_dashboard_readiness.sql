begin;
alter table public.personalized_workspace_setup add column dashboard_dismissed_at timestamptz;
create function public.set_dashboard_setup_dismissed(p_business uuid,p_dismissed boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business and user_id=auth.uid() and role in ('owner','admin')) then
  raise exception 'Access denied' using errcode='42501'; end if;
 update public.personalized_workspace_setup set dashboard_dismissed_at=case when p_dismissed then now() else null end,
  version=version+1,updated_at=now() where business_id=p_business;
 if not found then raise exception 'Setup has not been started' using errcode='P0002'; end if;
end $$;
revoke all on function public.set_dashboard_setup_dismissed(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_dashboard_setup_dismissed(uuid,boolean) to authenticated;

create table public.payment_fee_disclosure_acknowledgments(
 business_id uuid not null references public.businesses(id) on delete cascade,
 version text not null,user_id uuid not null references auth.users(id),acknowledged_at timestamptz not null default now(),
 primary key(business_id,version)
);
alter table public.payment_fee_disclosure_acknowledgments enable row level security;
revoke all on public.payment_fee_disclosure_acknowledgments from public,anon,authenticated;
grant select on public.payment_fee_disclosure_acknowledgments to authenticated;
create policy fee_ack_read on public.payment_fee_disclosure_acknowledgments for select to authenticated
 using(public.has_business_role(business_id,array['owner','admin']) or public.is_servonas_platform_admin());
create function public.acknowledge_payment_fees(p_business uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business and user_id=auth.uid() and role in ('owner','admin')) then
  raise exception 'Access denied' using errcode='42501'; end if;
 insert into public.payment_fee_disclosure_acknowledgments(business_id,version,user_id)
 values(p_business,'2026-12-v1',auth.uid()) on conflict(business_id,version) do nothing;
end $$;
revoke all on function public.acknowledge_payment_fees(uuid) from public,anon,authenticated,service_role;
grant execute on function public.acknowledge_payment_fees(uuid) to authenticated;

-- Preserve the canonical allowance RPC and fail closed if a metered workspace
-- has no stable cycle anchor. A moving now() anchor would bypass the limit.
create or replace function public.claim_manual_booking_allowance(p_business_id uuid,p_request_key text,p_actor_user_id uuid)
returns table(allowed boolean,usage_id uuid,remaining integer,reason text)
language plpgsql security definer set search_path='' as $$
declare v_profile public.business_pricing_profiles; v_anchor timestamptz; v_cycle timestamptz;
 v_used integer; v_existing public.manual_booking_usage_ledger;
begin
 if p_request_key is null or length(btrim(p_request_key)) not between 1 and 200 then
  raise exception 'Invalid request key' using errcode='22023';
 end if;
 -- All callers serialize on the same tenant row, including tenants without a pricing profile.
 perform 1 from public.businesses where id=p_business_id and is_deleted=false for update;
 if not found then raise exception 'Business not found' using errcode='P0002'; end if;
 select * into v_profile from public.business_pricing_profiles where business_id=p_business_id for update;
 if found and v_profile.rollout_enabled and v_profile.plan_key<>'legacy' then
  if v_profile.plan_key<>'starter' then return query select true,null::uuid,null::integer,'unmetered'; return; end if;
  v_anchor:=v_profile.billing_anchor_at;
 else
  select starts_at into v_anchor from public.business_entitlements
   where business_id=p_business_id and entitlement_key='starter' and status='active'
    and source='system' and metadata->>'provisioned_by'='self_service'
    and starts_at<=now() and (ends_at is null or ends_at>now())
   order by starts_at desc limit 1;
  if not found then return query select true,null::uuid,null::integer,'unmetered'; return; end if;
 end if;
 if v_anchor is null then
  select starts_at into v_anchor from public.business_entitlements where business_id=p_business_id
   and entitlement_key='starter' and status='active' and source='system'
   and metadata->>'provisioned_by'='self_service' and starts_at<=now()
   and (ends_at is null or ends_at>now()) order by starts_at desc limit 1;
 end if;
 if v_anchor is null then raise exception 'Starter billing cycle is unavailable' using errcode='55000'; end if;
 select cycle_starts_at into v_cycle from public.pricing_billing_cycle_bounds(v_anchor,now());
 select count(*)::integer into v_used from public.manual_booking_usage_ledger
  where business_id=p_business_id and cycle_starts_at=v_cycle and state in ('reserved','consumed');
 select * into v_existing from public.manual_booking_usage_ledger
  where business_id=p_business_id and request_key=p_request_key;
 if found and v_existing.state in ('reserved','consumed') then
  return query select true,v_existing.id,greatest(0,10-v_used),'idempotent'; return;
 end if;
 if v_used>=10 then return query select false,null::uuid,0,'limit_reached'; return; end if;
 if v_existing.id is not null then
  update public.manual_booking_usage_ledger set state='reserved',cycle_starts_at=v_cycle,finalized_at=null where id=v_existing.id;
  return query select true,v_existing.id,9-v_used,'reserved'; return;
 end if;
 insert into public.manual_booking_usage_ledger(business_id,cycle_starts_at,request_key,actor_user_id,origin,state)
 values(p_business_id,v_cycle,p_request_key,p_actor_user_id,'staff_manual','reserved') returning id into usage_id;
 return query select true,usage_id,9-v_used,'reserved';
end $$;
revoke all on function public.claim_manual_booking_allowance(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_manual_booking_allowance(uuid,text,uuid) to service_role;

-- Serializes checkout creation without storing card data or granting access.
create table public.subscription_checkout_attempts(
 business_id uuid primary key references public.businesses(id) on delete cascade,
 attempt_id uuid not null unique default gen_random_uuid(),plan_key text not null check(plan_key in ('growth','scale')),
 payload jsonb not null,session_id text unique,state text not null default 'pending' check(state in ('pending','open','expired')),
 created_at timestamptz not null default now()
);
alter table public.subscription_checkout_attempts enable row level security;
revoke all on public.subscription_checkout_attempts from public,anon,authenticated;
grant select on public.subscription_checkout_attempts to service_role;
create function public.reserve_subscription_checkout(p_business uuid,p_plan text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.subscription_checkout_attempts; s public.business_platform_subscriptions;
begin
 perform 1 from public.businesses where id=p_business and is_deleted=false for update;
 if not found then raise exception 'Workspace not found' using errcode='P0002'; end if;
 select * into s from public.business_platform_subscriptions where business_id=p_business;
 if s.stripe_subscription_id is not null then raise exception 'Manage existing subscription' using errcode='55000'; end if;
 select * into a from public.subscription_checkout_attempts where business_id=p_business;
 if found and a.state<>'expired' then
  if a.state='pending' and a.created_at<now()-interval '23 hours' then raise exception 'Checkout needs reconciliation' using errcode='55000'; end if;
  return to_jsonb(a);
 end if;
 insert into public.subscription_checkout_attempts(business_id,plan_key,payload) values(p_business,p_plan,p_payload)
 on conflict(business_id) do update set attempt_id=excluded.attempt_id,plan_key=excluded.plan_key,payload=excluded.payload,
 session_id=null,state='pending',created_at=now() returning * into a;
 return to_jsonb(a);
end $$;
create function public.attach_subscription_checkout(p_business uuid,p_attempt uuid,p_session text,p_customer text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.businesses where id=p_business for update;
 update public.subscription_checkout_attempts set session_id=p_session,state='open'
 where business_id=p_business and attempt_id=p_attempt and state in ('pending','open') and (session_id is null or session_id=p_session);
 if not found then raise exception 'Checkout conflict' using errcode='55000'; end if;
 insert into public.business_platform_subscriptions(business_id,stripe_customer_id,stripe_checkout_session_id,status)
 values(p_business,p_customer,p_session,'checkout_pending')
 on conflict(business_id) do update set stripe_customer_id=excluded.stripe_customer_id,stripe_checkout_session_id=excluded.stripe_checkout_session_id,status='checkout_pending'
 where public.business_platform_subscriptions.stripe_subscription_id is null
 and (public.business_platform_subscriptions.stripe_customer_id is null or public.business_platform_subscriptions.stripe_customer_id=excluded.stripe_customer_id);
 if not found then raise exception 'Subscription conflict' using errcode='55000'; end if;
end $$;
create function public.expire_subscription_checkout(p_business uuid,p_attempt uuid,p_session text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update public.subscription_checkout_attempts set state='expired' where business_id=p_business and attempt_id=p_attempt and session_id=p_session and state='open';
 return found;
end $$;
revoke all on function public.reserve_subscription_checkout(uuid,text,jsonb),public.attach_subscription_checkout(uuid,uuid,text,text),public.expire_subscription_checkout(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.reserve_subscription_checkout(uuid,text,jsonb),public.attach_subscription_checkout(uuid,uuid,text,text),public.expire_subscription_checkout(uuid,uuid,text) to service_role;
-- Activate pricing only for a self-service Starter workspace with its own verified
-- checkout and an authoritative paid/trialing subscription. Legacy tenants are untouched.
create function public.activate_self_service_subscription(p_business uuid,p_subscription text,p_price text,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
declare e public.business_entitlements; s public.business_platform_subscriptions; plan text;
begin
 if p_status is null or p_status not in ('active','trialing') then return false; end if;
 perform 1 from public.businesses where id=p_business and is_deleted=false for update;
 if not found then return false; end if;
 select * into s from public.business_platform_subscriptions where business_id=p_business for update;
 if not found or s.stripe_subscription_id is distinct from p_subscription
  or not exists(select 1 from public.subscription_checkout_attempts a where a.business_id=p_business and a.state='open' and a.session_id=s.stripe_checkout_session_id) then return false; end if;
 select plan_key into plan from public.servonas_subscription_plan_prices where stripe_price_id=p_price and active=true;
 if plan is null or not exists(select 1 from public.subscription_checkout_attempts a
  where a.business_id=p_business and a.state='open' and a.plan_key=plan and a.payload->>'priceId'=p_price) then return false; end if;
 select * into e from public.business_entitlements where business_id=p_business and entitlement_key='starter'
  and status='active' and source='system' and metadata->>'provisioned_by'='self_service'
  and starts_at<=now() and (ends_at is null or ends_at>now()) order by starts_at desc limit 1 for update;
 if not found then return false; end if;
 if exists(select 1 from public.business_pricing_profiles where business_id=p_business and rollout_enabled and plan_key<>'starter') then return false; end if;
 insert into public.business_pricing_profiles(business_id,plan_key,rollout_enabled,billing_anchor_at,legacy_pricing_preserved)
 values(p_business,plan,true,e.starts_at,false)
 on conflict(business_id) do update set plan_key=excluded.plan_key,rollout_enabled=true,
  billing_anchor_at=coalesce(public.business_pricing_profiles.billing_anchor_at,excluded.billing_anchor_at),
  legacy_pricing_preserved=false,updated_at=now();
 update public.business_entitlements set entitlement_key=plan,status='active',source='billing_sync',
  metadata=jsonb_build_object('stripe_subscription_id',p_subscription,'stripe_subscription_status',p_status),updated_at=now()
  where id=e.id;
 return true;
end $$;
revoke all on function public.activate_self_service_subscription(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.activate_self_service_subscription(uuid,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
