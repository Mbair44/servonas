begin;

-- Preserve existing legacy/Pilot pricing. Only a newly inserted, explicitly
-- self-service Starter grant gets a new pricing profile and a stable fee anchor.
create function public.p0_initialize_self_service_pricing() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.entitlement_key='starter' and new.source='system' and new.status='active'
    and new.metadata->>'provisioned_by'='self_service'
    and not exists(select 1 from public.platform_business_owner_setups
      where business_id=new.business_id and customer_type in ('pilot','internal_test')) then
  insert into public.business_pricing_profiles(business_id,plan_key,billing_anchor_at,rollout_enabled,legacy_pricing_preserved)
  values(new.business_id,'starter',new.starts_at,true,false) on conflict(business_id) do nothing;
 end if;
 return new;
end $$;
revoke all on function public.p0_initialize_self_service_pricing() from public,anon,authenticated,service_role;
create trigger p0_initialize_self_service_pricing after insert on public.business_entitlements
 for each row execute function public.p0_initialize_self_service_pricing();

alter table public.business_platform_subscriptions add column billing_failure_started_at timestamptz;
create table public.platform_subscription_scheduled_changes(
 business_id uuid primary key references public.businesses(id) on delete restrict,
 subscription_id text not null,schedule_id text not null unique, target_plan text not null check(target_plan='growth'),
 effective_at timestamptz not null,updated_at timestamptz not null default now()
);
create table public.platform_billing_notifications(
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete restrict,
 event_key text not null unique, kind text not null, audience text not null check(audience in ('customer','admin')),
 effective_at timestamptz, created_at timestamptz not null default now(), next_attempt_at timestamptz not null default now(),
 attempts integer not null default 0, claim_token uuid, claimed_at timestamptz, sent_at timestamptz,
 status text not null default 'pending' check(status in ('pending','sending','sent','review'))
);
create index platform_billing_notifications_due on public.platform_billing_notifications(status,next_attempt_at);
alter table public.platform_subscription_scheduled_changes enable row level security;
alter table public.platform_billing_notifications enable row level security;
revoke all on public.platform_subscription_scheduled_changes,public.platform_billing_notifications from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.platform_subscription_scheduled_changes to service_role;
grant select on public.platform_billing_notifications to service_role;

create function public.p0_queue_billing_notice(b uuid,k text,kind text,audience text,at_time timestamptz)
returns void language sql security definer set search_path='' as $$
 insert into public.platform_billing_notifications(business_id,event_key,kind,audience,effective_at)
 values(b,k,kind,audience,at_time) on conflict(event_key) do nothing;
$$;
revoke all on function public.p0_queue_billing_notice(uuid,text,text,text,timestamptz) from public,anon,authenticated,service_role;

create function public.p0_subscription_notice_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare prefix text;
begin
 if tg_op='INSERT' then
  if new.status='past_due' then new.billing_failure_started_at:=now(); end if;
  return new;
 end if;
 if new.status='past_due' and old.status is distinct from 'past_due' then new.billing_failure_started_at:=now();
 elsif new.status in ('active','trialing','canceled') then new.billing_failure_started_at:=null; end if;
 prefix:=coalesce(new.stripe_subscription_id,'none');
 if new.stripe_subscription_id is null then return new; end if;
 if new.status='trialing' and old.status is distinct from 'trialing' then
  perform public.p0_queue_billing_notice(new.business_id,prefix||':trial-start','trial_started','customer',new.trial_ends_at);
 end if;
 if new.status='past_due' and old.status is distinct from 'past_due' then
  perform public.p0_queue_billing_notice(new.business_id,prefix||':failed:'||new.billing_failure_started_at::text,'payment_failed','customer',new.billing_failure_started_at);
  perform public.p0_queue_billing_notice(new.business_id,prefix||':admin-failed:'||new.billing_failure_started_at::text,'payment_failed','admin',new.billing_failure_started_at);
 end if;
 if new.cancel_at_period_end and not old.cancel_at_period_end then
  perform public.p0_queue_billing_notice(new.business_id,prefix||':cancel:'||coalesce(new.current_period_ends_at::text,new.reconciliation_version::text),'cancel_requested','customer',new.current_period_ends_at);
 end if;
 if new.status='canceled' and old.status is distinct from 'canceled' then
  perform public.p0_queue_billing_notice(new.business_id,prefix||':ended','subscription_ended','customer',now());
  perform public.p0_queue_billing_notice(new.business_id,prefix||':admin-ended','subscription_ended','admin',now());
 end if;
 if old.plan_key is not null and new.plan_key is distinct from old.plan_key and new.status in ('active','trialing') then
  perform public.p0_queue_billing_notice(new.business_id,prefix||':plan:'||new.reconciliation_version::text,'plan_changed','customer',new.current_period_ends_at);
 end if;
 return new;
end $$;
revoke all on function public.p0_subscription_notice_trigger() from public,anon,authenticated,service_role;
create trigger p0_subscription_notice before insert or update on public.business_platform_subscriptions
 for each row execute function public.p0_subscription_notice_trigger();

create function public.p0_collection_notice_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform public.p0_queue_billing_notice(new.business_id,new.stripe_invoice_id||':paid','payment_succeeded','customer',new.paid_at);
 if not exists(select 1 from public.platform_subscription_collections where business_id=new.business_id and stripe_invoice_id<>new.stripe_invoice_id) then
  perform public.p0_queue_billing_notice(new.business_id,new.business_id::text||':first-paid','new_subscription','admin',new.paid_at);
 end if;
 return new;
end $$;
revoke all on function public.p0_collection_notice_trigger() from public,anon,authenticated,service_role;
create trigger p0_collection_notice after insert on public.platform_subscription_collections
 for each row execute function public.p0_collection_notice_trigger();

create function public.p0_scheduled_change_notice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform public.p0_queue_billing_notice(new.business_id,new.schedule_id||':scheduled','downgrade_scheduled','customer',new.effective_at);
 return new;
end $$;
revoke all on function public.p0_scheduled_change_notice() from public,anon,authenticated,service_role;
create trigger p0_scheduled_change_notice after insert or update on public.platform_subscription_scheduled_changes
 for each row execute function public.p0_scheduled_change_notice();

-- Called by the existing scheduled worker. Repeated scans use stable event keys.
create function public.p0_enqueue_billing_reminders() returns void
language plpgsql security definer set search_path='' as $$
declare s record; c record; d integer;
begin
 for s in select * from public.business_platform_subscriptions where
  (status='trialing' and trial_ends_at>now() and trial_ends_at<=now()+interval '7 days')
  or (status='past_due' and billing_failure_started_at is not null)
 loop
  if s.status='trialing' then
   foreach d in array array[7,1] loop
    if s.trial_ends_at<=now()+make_interval(days=>d) then
     perform public.p0_queue_billing_notice(s.business_id,s.stripe_subscription_id||':trial-'||s.trial_ends_at::text||':'||d,'trial_ending','customer',s.trial_ends_at);
    end if;
   end loop;
  else
   foreach d in array array[3,6,7] loop
    if now()>=s.billing_failure_started_at+make_interval(days=>d) then
     perform public.p0_queue_billing_notice(s.business_id,s.stripe_subscription_id||':failure-'||s.billing_failure_started_at::text||':'||d,
      case when d=7 then 'grace_ended' else 'payment_reminder' end,'customer',s.billing_failure_started_at+make_interval(days=>7));
    end if;
   end loop;
  end if;
 end loop;
 for c in select * from public.platform_access_controls where grant_plan is not null and grant_ends_at>now() and grant_ends_at<=now()+interval '7 days' loop
  foreach d in array array[7,1] loop
   if c.grant_ends_at<=now()+make_interval(days=>d) then
    perform public.p0_queue_billing_notice(c.business_id,c.business_id::text||':grant-'||c.grant_ends_at::text||':'||d,'complimentary_ending','customer',c.grant_ends_at);
   end if;
  end loop;
 end loop;
end $$;
revoke all on function public.p0_enqueue_billing_reminders() from public,anon,authenticated,service_role;
grant execute on function public.p0_enqueue_billing_reminders() to service_role;

create function public.p0_claim_billing_notices(p_since timestamptz,p_limit integer default 25)
returns table(id uuid,token uuid,kind text,audience text,effective_at timestamptz,recipient text)
language plpgsql security definer set search_path='' as $$
begin
 if p_since is null then raise exception 'Notification start required'; end if;
 return query with picked as (
  select n.id from public.platform_billing_notifications n where n.created_at>=p_since and n.next_attempt_at<=now()
   and (n.status='pending' or (n.status='sending' and n.claimed_at<now()-interval '10 minutes'))
   and n.attempts<8 order by n.created_at for update skip locked limit least(greatest(p_limit,1),100)
 ), claimed as (
  update public.platform_billing_notifications n set status='sending',claim_token=gen_random_uuid(),claimed_at=now(),attempts=n.attempts+1
   from picked where n.id=picked.id returning n.*
 )
 select n.id,n.claim_token,n.kind,n.audience,n.effective_at,
  case when n.audience='customer' then u.email::text else null::text end
 from claimed n join public.businesses b on b.id=n.business_id
 left join auth.users u on u.id=b.owner_user_id and u.email_confirmed_at is not null;
end $$;
revoke all on function public.p0_claim_billing_notices(timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function public.p0_claim_billing_notices(timestamptz,integer) to service_role;

create function public.p0_finish_billing_notice(p_id uuid,p_token uuid,p_sent boolean)
returns void language sql security definer set search_path='' as $$
 update public.platform_billing_notifications set status=case when p_sent then 'sent' when attempts>=8 then 'review' else 'pending' end,
 sent_at=case when p_sent then now() else null end,claim_token=null,next_attempt_at=now()+interval '15 minutes'
 where id=p_id and claim_token=p_token and status='sending';
$$;
revoke all on function public.p0_finish_billing_notice(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.p0_finish_billing_notice(uuid,uuid,boolean) to service_role;


create policy "business managers read scheduled subscription changes" on public.platform_subscription_scheduled_changes
 for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
grant select on public.platform_subscription_scheduled_changes to authenticated;
create function public.p0_clear_completed_scheduled_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status in ('canceled','incomplete_expired') or
  (new.plan_key='growth' and new.status in ('active','trialing')) then
  delete from public.platform_subscription_scheduled_changes
   where business_id=new.business_id and subscription_id=new.stripe_subscription_id;
 end if;
 return new;
end $$;
revoke all on function public.p0_clear_completed_scheduled_change() from public,anon,authenticated,service_role;
create trigger p0_clear_completed_scheduled_change after update on public.business_platform_subscriptions
 for each row execute function public.p0_clear_completed_scheduled_change();

-- Derive both boundaries from the original UTC anchor, including month ends.
create or replace function public.pricing_billing_cycle_bounds(p_anchor timestamptz,p_at timestamptz default now())
returns table(cycle_starts_at timestamptz,cycle_ends_at timestamptz)
language plpgsql immutable set search_path='' as $$
declare a timestamp:=coalesce(p_anchor,p_at) at time zone 'UTC'; m integer; st timestamp;
begin
 m:=greatest(0,(extract(year from p_at at time zone 'UTC')::integer-extract(year from a)::integer)*12+
  extract(month from p_at at time zone 'UTC')::integer-extract(month from a)::integer);
 st:=a+make_interval(months=>m);
 if (st at time zone 'UTC')>p_at and m>0 then m:=m-1; st:=a+make_interval(months=>m); end if;
 return query select st at time zone 'UTC',(a+make_interval(months=>m+1)) at time zone 'UTC';
end $$;

-- Reject conflicting idempotency reuse and use bigint arithmetic for large payments.
create or replace function public.reserve_platform_fee(p_business_id uuid,p_cycle_starts_at timestamptz,p_cycle_ends_at timestamptz,p_idempotency_key text,p_eligible_amount_cents integer,p_expires_at timestamptz)
returns table(reservation_id uuid,fee_cents integer,remaining_cap_cents integer)
language plpgsql security definer set search_path='' as $$
declare v_profile public.business_pricing_profiles; v_cycle public.platform_fee_cycles;
 v_fee integer; v_existing public.platform_fee_reservations; v_start timestamptz; v_end timestamptz;
begin
 if p_eligible_amount_cents is null or p_eligible_amount_cents<0 or p_expires_at<=now()
  or p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 1 and 200 then
  raise exception 'Invalid fee reservation'; end if;
 select * into v_profile from public.business_pricing_profiles where business_id=p_business_id for update;
 if not found or v_profile.plan_key='legacy' or not v_profile.rollout_enabled then return query select null::uuid,0,9900; return; end if;
 select cycle_starts_at,cycle_ends_at into v_start,v_end from public.pricing_billing_cycle_bounds(v_profile.billing_anchor_at,now());
 if p_cycle_starts_at is distinct from v_start or p_cycle_ends_at is distinct from v_end then raise exception 'Invalid billing cycle'; end if;
 insert into public.platform_fee_cycles(business_id,cycle_starts_at,cycle_ends_at) values(p_business_id,v_start,v_end)
 on conflict(business_id,cycle_starts_at) do nothing;
 select * into v_cycle from public.platform_fee_cycles where business_id=p_business_id and cycle_starts_at=v_start for update;
 select * into v_existing from public.platform_fee_reservations where business_id=p_business_id and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.eligible_amount_cents<>p_eligible_amount_cents or v_existing.cycle_id<>v_cycle.id or v_existing.state='released'
   then raise exception 'Conflicting fee reservation'; end if;
  return query select v_existing.id,v_existing.reserved_fee_cents,greatest(v_cycle.cap_cents-v_cycle.captured_cents-v_cycle.reserved_cents,0); return;
 end if;
 v_fee:=least(((p_eligible_amount_cents::bigint*300+5000)/10000)::integer,greatest(v_cycle.cap_cents-v_cycle.captured_cents-v_cycle.reserved_cents,0));
 insert into public.platform_fee_reservations(business_id,cycle_id,idempotency_key,eligible_amount_cents,reserved_fee_cents,state,expires_at)
 values(p_business_id,v_cycle.id,p_idempotency_key,p_eligible_amount_cents,v_fee,'reserved',p_expires_at) returning * into v_existing;
 update public.platform_fee_cycles set reserved_cents=reserved_cents+v_fee,updated_at=now() where id=v_cycle.id;
 insert into public.platform_fee_ledger(business_id,cycle_id,reservation_id,event_key,event_type,amount_cents,eligible_amount_cents,metadata)
 values(p_business_id,v_cycle.id,v_existing.id,'reserve:'||p_business_id::text||':'||p_idempotency_key,'reserved',v_fee,p_eligible_amount_cents,'{"basis_points":300}');
 return query select v_existing.id,v_fee,greatest(v_cycle.cap_cents-v_cycle.captured_cents-v_cycle.reserved_cents-v_fee,0);
end $$;
revoke all on function public.reserve_platform_fee(uuid,timestamptz,timestamptz,text,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.reserve_platform_fee(uuid,timestamptz,timestamptz,text,integer,timestamptz) to service_role;

-- A verified successful charge may have no ApplicationFee object when the cap
-- was already reached. Positive reservations still require the provider fee ID.
create or replace function public.finalize_platform_fee_reservation(
 p_reservation_id uuid,p_provider_payment_id text,p_provider_charge_id text,
 p_provider_application_fee_id text,p_provider_application_fee_cents integer,p_event_key text
) returns boolean language plpgsql security definer set search_path='' as $$
declare v public.platform_fee_reservations;
begin
 select * into v from public.platform_fee_reservations where id=p_reservation_id for update;
 if not found then raise exception 'Fee reservation not found'; end if;
 if p_provider_payment_id is null or p_provider_charge_id is null or p_provider_application_fee_cents is null
  or (v.reserved_fee_cents>0 and p_provider_application_fee_id is null)
  or p_provider_application_fee_cents<>v.reserved_fee_cents then raise exception 'Verified fee does not match reservation'; end if;
 if v.state='captured' then
  if v.payment_reference is distinct from p_provider_payment_id or v.provider_charge_id is distinct from p_provider_charge_id
   or v.provider_application_fee_id is distinct from p_provider_application_fee_id then raise exception 'Conflicting Stripe identity'; end if;
  return true;
 end if;
 if v.state<>'reserved' then raise exception 'Fee reservation cannot be captured'; end if;
 update public.platform_fee_reservations set state='captured',payment_reference=p_provider_payment_id,provider_charge_id=p_provider_charge_id,
  provider_application_fee_id=p_provider_application_fee_id,captured_at=now(),updated_at=now() where id=v.id;
 update public.platform_fee_cycles set reserved_cents=reserved_cents-v.reserved_fee_cents,
  captured_cents=captured_cents+v.reserved_fee_cents,updated_at=now() where id=v.cycle_id;
 insert into public.platform_fee_ledger(business_id,cycle_id,reservation_id,event_key,event_type,amount_cents,eligible_amount_cents,provider_payment_id,metadata)
 values(v.business_id,v.cycle_id,v.id,p_event_key,'captured',v.reserved_fee_cents,v.eligible_amount_cents,p_provider_payment_id,
  jsonb_build_object('provider_charge_id',p_provider_charge_id,'provider_application_fee_id',p_provider_application_fee_id))
 on conflict(event_key) do nothing;
 return true;
end $$;
revoke all on function public.finalize_platform_fee_reservation(uuid,text,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.finalize_platform_fee_reservation(uuid,text,text,text,integer,text) to service_role;


-- A single verified owner may reserve one trial across all workspaces.
create table public.platform_subscription_trial_claims(
 owner_user_id uuid primary key references auth.users(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict,
 state text not null check(state in ('reserved','used','released')),
 checkout_session_id text,updated_at timestamptz not null default now()
);
alter table public.platform_subscription_trial_claims enable row level security;
revoke all on public.platform_subscription_trial_claims from public,anon,authenticated,service_role;
create function public.p0_reserve_subscription_trial(p_business uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; c public.platform_subscription_trial_claims;
begin
 select b.owner_user_id into owner_id from public.businesses b join auth.users u on u.id=b.owner_user_id
 where b.id=p_business and not b.is_deleted and u.email_confirmed_at is not null;
 if owner_id is null then raise exception 'Verified owner required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,982));
 if exists(select 1 from public.business_platform_subscriptions s join public.businesses b on b.id=s.business_id
  where b.owner_user_id=owner_id and s.stripe_subscription_id is not null) then return false; end if;
 select * into c from public.platform_subscription_trial_claims where owner_user_id=owner_id for update;
 if found and c.state='used' then return false; end if;
 if found and c.state='reserved' then return c.business_id=p_business; end if;
 insert into public.platform_subscription_trial_claims(owner_user_id,business_id,state)
 values(owner_id,p_business,'reserved') on conflict(owner_user_id) do update
 set business_id=excluded.business_id,state='reserved',checkout_session_id=null,updated_at=now();
 return true;
end $$;
revoke all on function public.p0_reserve_subscription_trial(uuid) from public,anon,authenticated,service_role;
grant execute on function public.p0_reserve_subscription_trial(uuid) to service_role;
create function public.p0_trial_claim_used() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status='trialing' and new.stripe_subscription_id is not null then
  update public.platform_subscription_trial_claims set state='used',checkout_session_id=new.stripe_checkout_session_id,updated_at=now()
   where business_id=new.business_id and state='reserved';
 end if;
 return new;
end $$;
revoke all on function public.p0_trial_claim_used() from public,anon,authenticated,service_role;
create trigger p0_trial_claim_used after update on public.business_platform_subscriptions
 for each row execute function public.p0_trial_claim_used();
-- Only a verified expired Checkout session can release an unused reservation.
create function public.p0_release_expired_trial(p_business uuid,p_session text) returns void
language sql security definer set search_path='' as $$
 update public.platform_subscription_trial_claims c set state='released',checkout_session_id=p_session,updated_at=now()
 where c.business_id=p_business and c.state='reserved'
  and exists(select 1 from public.subscription_checkout_attempts a where a.business_id=p_business and a.session_id=p_session)
  and not exists(select 1 from public.business_platform_subscriptions s where s.business_id=p_business and s.stripe_subscription_id is not null);
$$;
revoke all on function public.p0_release_expired_trial(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.p0_release_expired_trial(uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
