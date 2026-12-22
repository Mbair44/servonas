begin;

-- Internal resolver shared by database write guards. No pricing-profile fallback.
create function public.p0_effective_entitlement_plan(b uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare e record; s record;
begin
 if exists(select 1 from public.business_entitlements where business_id=b and status='suspended') then return null; end if;
 select * into e from public.business_entitlements where business_id=b
  and status in ('active','grace_period','scheduled')
  order by (status in ('active','grace_period')) desc,starts_at desc,created_at desc limit 1;
 if not found or e.status not in ('active','grace_period','scheduled') or e.starts_at>now()
  or (e.status in ('active','scheduled') and e.ends_at is not null and e.ends_at<=now()
      and (e.grace_period_ends_at is null or e.grace_period_ends_at<=now()))
  or (e.status='grace_period' and (e.grace_period_ends_at is null or e.grace_period_ends_at<=now()))
 then return null; end if;
 if e.source='billing_sync' then
  select status,stripe_subscription_id into s from public.business_platform_subscriptions where business_id=b;
  if not found or s.stripe_subscription_id is distinct from e.metadata->>'stripe_subscription_id'
    or s.stripe_subscription_id is null
    or not (s.status in ('active','trialing') or (s.status='past_due' and (e.status='grace_period' or (e.ends_at<=now() and e.grace_period_ends_at>now()))))
  then return null; end if;
 end if;
 if e.entitlement_key in ('pilot','starter','growth','scale') then return e.entitlement_key; end if;
 return null;
end $$;
revoke all on function public.p0_effective_entitlement_plan(uuid) from public,anon,authenticated;
grant execute on function public.p0_effective_entitlement_plan(uuid) to service_role;

-- Denials are recorded even when no entitlement row exists. The RPC checks
-- membership before accepting an event and never grants access.
create table public.capability_denial_events(
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 actor_user_id uuid, capability text not null, reason text not null, occurred_at timestamptz not null default now()
);
alter table public.capability_denial_events enable row level security;
revoke all on public.capability_denial_events from public,anon,authenticated;
grant select,insert on public.capability_denial_events to service_role;
create or replace function public.record_entitlement_access_denied(p_business_id uuid,p_capability text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare e record;
begin
 if auth.role() is distinct from 'service_role' and public.is_business_member(p_business_id) is not true then
  raise exception 'Permission denied' using errcode='42501'; end if;
 if p_capability not in ('business_onboarding','team_management','employee_import','employee_invitations',
 'timekeeping','mobile_app','csv_inventory_import','csv_customer_import','ai_assisted_imports','ai_assistant','marketing_integrations','advanced_marketing_analytics',
 'customer_management','customer_migration','schedule_management','dispatch','job_management','territory_management',
 'estimates','invoices','online_booking','reporting','inventory','website_builder','email_notifications','manual_bookings',
 'sms_messaging','voice_calling','smart_upsells','fleet_route_management','multi_location','advanced_reporting',
 'advanced_team_permissions','advanced_workforce_intelligence','scenario_planning')
 or p_reason not in ('no_entitlement','scheduled','expired','suspended','canceled','superseded',
 'capability_not_included','limit_reached','evaluation_failed') then
  raise exception 'Invalid denial' using errcode='22023'; end if;
 insert into public.capability_denial_events(business_id,actor_user_id,capability,reason)
 values(p_business_id,auth.uid(),p_capability,p_reason);
 select * into e from public.business_entitlements where business_id=p_business_id order by starts_at desc,created_at desc limit 1;
 if found then
  insert into public.business_entitlement_audit_events(business_id,entitlement_id,event_type,actor_user_id,entitlement_key,status,metadata)
  values(p_business_id,e.id,'capability_access_denied',auth.uid(),e.entitlement_key,e.status,
   jsonb_build_object('capability',p_capability,'reason',p_reason));
 end if;
end $$;
revoke all on function public.record_entitlement_access_denied(uuid,text,text) from public,anon;
grant execute on function public.record_entitlement_access_denied(uuid,text,text) to authenticated,service_role;

-- Serialize manual usage on the business row. The entitlement controls the
-- limit even when the pricing profile is absent or stale.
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
   and status in ('active','grace_period','scheduled') order by starts_at desc limit 1;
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

-- Only the public plan names are usable for new template selections. Existing
-- published pointers and historical revisions remain intact on downgrade.
create or replace function public.website_visual_plan(b uuid) returns text
language sql stable security definer set search_path='' as $$
 select case when public.p0_effective_entitlement_plan(b) in ('starter','growth','scale')
  then public.p0_effective_entitlement_plan(b) else null end
$$;

create function public.p0_guard_tier_write() returns trigger
language plpgsql security definer set search_path='' as $$
declare plan text;
begin
 if tg_op='UPDATE' and to_jsonb(new)->>'business_id' is distinct from to_jsonb(old)->>'business_id' then
  raise exception 'Tenant reassignment is not allowed' using errcode='42501'; end if;
 -- Core scheduling may mark an existing route stale after a booking change.
 if tg_table_name='route_plans' and tg_op='UPDATE' and
   (to_jsonb(new)-array['calculation_status','stale_at','version','updated_at']) =
   (to_jsonb(old)-array['calculation_status','stale_at','version','updated_at'])
   and to_jsonb(new)->>'calculation_status'='stale' then return new; end if;
 plan:=public.p0_effective_entitlement_plan(new.business_id);
 if plan is null or (tg_argv[0]='growth' and plan not in ('pilot','growth','scale'))
   or (tg_argv[0]='scale' and plan not in ('pilot','scale')) then
  raise exception 'Current entitlement does not include this feature' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.p0_guard_tier_write() from public,anon,authenticated;

-- Gate direct PostgREST and RPC writes as well as application actions.
do $$ declare t text; begin
 foreach t in array array['business_smart_upsell_settings','smart_upsell_eligible_inventory_items',
 'smart_upsell_excluded_inventory_items','smart_upsell_eligible_packages','smart_upsell_trigger_categories',
 'route_plans','technician_routes',
 'route_stops','route_legs','route_optimization_runs','route_suggestions'] loop
  execute format('create trigger p0_tier_write before insert or update on public.%I for each row execute function public.p0_guard_tier_write(%L)',t,'growth');
 end loop;
end $$;
-- Already accepted payments and provider callbacks must still reconcile after
-- downgrade. Creation is gated here; subsequent transitions retain their
-- existing service-only permissions and state machine.
create trigger p0_tier_create before insert on public.smart_upsell_offers
 for each row execute function public.p0_guard_tier_write('growth');
create trigger p0_tier_create before insert on public.smart_upsell_sms_deliveries
 for each row execute function public.p0_guard_tier_write('growth');

-- Consent evidence is written by verified inbound/booking server operations.
-- A workspace administrator may not manufacture phone consent via contact rows.
revoke insert,update,delete,truncate on public.customer_sms_consents from public,anon,authenticated;
drop policy if exists "owners and admins manage customer contact channels" on public.customer_contact_channels;
create policy "owners and admins manage nonconsent contact channels" on public.customer_contact_channels
 for all to authenticated using(public.has_business_role(business_id,array['owner','admin']))
 with check(public.has_business_role(business_id,array['owner','admin'])
 and (channel_type<>'phone' or consent_status in ('unknown','opted_out','inbound_contact')));
create function public.p0_guard_phone_consent() returns trigger
language plpgsql set search_path='' as $$
begin
 if current_user in ('anon','authenticated') and tg_op='UPDATE' and old.channel_type='phone'
    and old.consent_status='opted_out' and new.consent_status<>'opted_out' then
  raise exception 'Verified consent evidence required' using errcode='42501'; end if;
 if current_user in ('anon','authenticated') and
   ((new.channel_type='phone' and new.consent_status='express') or
    (tg_op='UPDATE' and old.channel_type='phone' and old.consent_status='express' and
      (new.channel_type,new.normalized_value,new.business_id,new.customer_id,new.consent_status,new.consent_source,new.consent_recorded_at)
      is distinct from (old.channel_type,old.normalized_value,old.business_id,old.customer_id,old.consent_status,old.consent_source,old.consent_recorded_at)))
 then raise exception 'Verified consent evidence required' using errcode='42501'; end if;
 return new;
end $$;
create trigger p0_phone_consent before insert or update on public.customer_contact_channels
 for each row execute function public.p0_guard_phone_consent();
revoke all on function public.p0_guard_phone_consent() from public,anon,authenticated;

-- Preserve the explicit transactional checkbox on public service bookings.
-- Only the server may record it, and an existing STOP cannot be overwritten.
create function public.record_public_service_sms_consent(p_submission_id uuid,p_disclosure text,p_version text)
returns void language plpgsql security definer set search_path='' as $$
declare s record; phone text;
begin
 if nullif(btrim(p_disclosure),'') is null or nullif(btrim(p_version),'') is null then
  raise exception 'Consent disclosure required' using errcode='22023'; end if;
 select * into s from public.public_booking_submissions where id=p_submission_id
  and status='accepted' and sms_consent and job_id is not null and customer_id is not null for update;
 if not found then raise exception 'Verified booking consent required' using errcode='42501'; end if;
 select phone_normalized into phone from public.customers where business_id=s.business_id and id=s.customer_id and not is_deleted;
 if phone is null or phone !~ '^\+[1-9][0-9]{7,14}$' then
  raise exception 'Valid phone required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(s.business_id::text||':'||phone,31));
 if exists(select 1 from public.customer_sms_consents where business_id=s.business_id and phone_e164=phone and status='opted_out')
 or exists(select 1 from public.customers where business_id=s.business_id and id=s.customer_id and sms_consent_status='opted_out')
 then return; end if;
 insert into public.customer_sms_consents(business_id,customer_id,phone_e164,status,source,evidence)
 values(s.business_id,s.customer_id,phone,'express','web_service_booking',
  jsonb_build_object('submission_id',s.id,'job_id',s.job_id,'granted',true,'disclosure',p_disclosure,'disclosure_version',p_version))
 on conflict(business_id,phone_e164) do update set customer_id=excluded.customer_id,status=excluded.status,
  source=excluded.source,evidence=excluded.evidence,provider_message_id=null,recorded_at=now(),updated_at=now();
 update public.customers set sms_consent_status='express',sms_consent_recorded_at=now(),updated_at=now()
  where business_id=s.business_id and id=s.customer_id;
end $$;
revoke all on function public.record_public_service_sms_consent(uuid,text,text) from public,anon,authenticated;
grant execute on function public.record_public_service_sms_consent(uuid,text,text) to service_role;

-- Limit rollback selection while retaining all historical revisions.
create function public.p0_guard_revision_window() returns trigger
language plpgsql security definer set search_path='' as $$
declare plan text; lim integer; position bigint;
begin
 if new.published_revision_id is null or new.published_revision_id is not distinct from old.published_revision_id then return new; end if;
 if tg_op='UPDATE' and to_jsonb(new)->>'business_id' is distinct from to_jsonb(old)->>'business_id' then
  raise exception 'Tenant reassignment is not allowed' using errcode='42501'; end if;
 -- Core scheduling may mark an existing route stale after a booking change.
 if tg_table_name='route_plans' and tg_op='UPDATE' and
   (to_jsonb(new)-array['calculation_status','stale_at','version','updated_at']) =
   (to_jsonb(old)-array['calculation_status','stale_at','version','updated_at'])
   and to_jsonb(new)->>'calculation_status'='stale' then return new; end if;
 plan:=public.p0_effective_entitlement_plan(new.business_id);
 lim:=case plan when 'starter' then 5 when 'growth' then 25 when 'scale' then 100 else null end;
 if lim is null then raise exception 'Website entitlement required' using errcode='42501'; end if;
 select n into position from (
  select id,row_number() over(order by created_at desc,id desc) n from public.website_visual_revisions
  where business_id=new.business_id and site_id=new.id
 ) r where id=new.published_revision_id;
 if position is null or position>lim then raise exception 'Revision outside current plan window' using errcode='42501'; end if;
 return new;
end $$;
create trigger p0_revision_window before update of published_revision_id on public.website_visual_sites
 for each row execute function public.p0_guard_revision_window();
revoke all on function public.p0_guard_revision_window() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
