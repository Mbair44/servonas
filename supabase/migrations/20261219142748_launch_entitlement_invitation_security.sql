begin;

-- Reuse the audited, nonbilling pilot entitlement for explicitly internal workspaces.
create function public.ensure_internal_test_entitlement(p_business_id uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if public.is_servonas_platform_admin() is not true then raise exception 'Platform administrator access required' using errcode='42501'; end if;
 perform 1 from public.businesses where id=p_business_id and is_deleted=false for update;
 if not found or not exists(select 1 from public.platform_business_owner_setups where business_id=p_business_id and customer_type='internal_test') then
  raise exception 'Internal test workspace required' using errcode='42501';
 end if;
 if exists(select 1 from public.business_entitlements where business_id=p_business_id and status in ('scheduled','active','grace_period')) then
  return;
 end if;
 perform public.grant_pilot_entitlement_admin(p_business_id,p_reason);
end $$;
revoke all on function public.ensure_internal_test_entitlement(uuid,text) from public,anon;
grant execute on function public.ensure_internal_test_entitlement(uuid,text) to authenticated;

create function public.initialize_internal_test_entitlement()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.customer_type='internal_test' then
  perform public.ensure_internal_test_entitlement(new.business_id,'Internal/Test workspace provisioned by platform administrator');
 end if;
 return new;
end $$;
revoke all on function public.initialize_internal_test_entitlement() from public,anon,authenticated;
create trigger initialize_internal_test_entitlement after insert on public.platform_business_owner_setups
 for each row execute function public.initialize_internal_test_entitlement();

-- Never regress an activated owner or overwrite a successful invitation on a retry.
create or replace function public.admin_mark_owner_invitation_status(
 p_business_id uuid,p_owner_status text,p_owner_invited_at timestamptz,p_owner_activation_link text,p_changed_by uuid
) returns void language plpgsql security definer set search_path='' as $$
declare v_name text; v_status text;
begin
 if public.is_servonas_platform_admin() is not true or auth.uid() is distinct from p_changed_by then
  raise exception 'Platform administrator access required' using errcode='42501';
 end if;
 if p_owner_status is distinct from 'invited' then raise exception 'Only successful invitations may be recorded' using errcode='22023'; end if;
 select name into v_name from public.businesses where id=p_business_id and is_deleted=false;
 select owner_status into v_status from public.platform_business_owner_setups where business_id=p_business_id for update;
 if v_name is null or v_status is null then raise exception 'Business not found' using errcode='P0002'; end if;
 if v_status in ('invited','activated') then return; end if;
 update public.platform_business_owner_setups set owner_status='invited',owner_invited_at=coalesce(p_owner_invited_at,now()),
  last_activation_link=coalesce(p_owner_activation_link,last_activation_link),updated_at=now() where business_id=p_business_id;
 insert into public.platform_business_admin_events(business_id,business_name,event_type,actor_user_id,metadata)
 values(p_business_id,v_name,'website_management_changed',auth.uid(),jsonb_build_object('owner_status','invited'));
end $$;
revoke all on function public.admin_mark_owner_invitation_status(uuid,text,timestamptz,text,uuid) from public,anon;
grant execute on function public.admin_mark_owner_invitation_status(uuid,text,timestamptz,text,uuid) to authenticated;

-- Only the trusted server may bind the authenticated, verified identity to the reserved owner.
create or replace function public.activate_admin_created_business_owner(p_business_id uuid,p_user_id uuid,p_user_email text)
returns void language plpgsql security definer set search_path='' as $$
declare v_setup public.platform_business_owner_setups; v_owner uuid; v_name text;
begin
 select * into v_setup from public.platform_business_owner_setups where business_id=p_business_id for update;
 if not found then raise exception 'Activation setup not found' using errcode='P0002'; end if;
 if not exists(select 1 from auth.users where id=p_user_id and email_confirmed_at is not null
  and lower(email)=lower(v_setup.owner_email) and lower(email)=lower(coalesce(p_user_email,''))) then
  raise exception 'Verified invited identity required' using errcode='42501';
 end if;
 select owner_user_id,name into v_owner,v_name from public.businesses where id=p_business_id and is_deleted=false for update;
 if not found or (v_owner is not null and v_owner<>p_user_id) then raise exception 'Business owner mismatch' using errcode='42501'; end if;
 if v_setup.owner_status='activated' then
  if v_owner=p_user_id and exists(select 1 from public.business_members where business_id=p_business_id and user_id=p_user_id and role='owner') then return; end if;
  raise exception 'Activated owner mismatch' using errcode='42501';
 end if;
 insert into public.business_members(business_id,user_id,role) values(p_business_id,p_user_id,'owner')
 on conflict(business_id,user_id) do update set role='owner';
 update public.businesses set owner_user_id=p_user_id,updated_at=now() where id=p_business_id;
 update public.platform_business_owner_setups set owner_status='activated',owner_activated_at=now(),updated_at=now() where business_id=p_business_id;
 insert into public.platform_business_admin_events(business_id,business_name,event_type,actor_user_id,metadata)
 values(p_business_id,v_name,'website_management_changed',p_user_id,'{"owner_activated":true}'::jsonb);
end $$;
revoke all on function public.activate_admin_created_business_owner(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.activate_admin_created_business_owner(uuid,uuid,text) to service_role;

-- Reuse the existing manual usage ledger. Self-service Starter access does not
-- require activating the separate pricing/fee rollout or a Stripe subscription.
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
 select cycle_starts_at into v_cycle from public.pricing_billing_cycle_bounds(coalesce(v_anchor,now()),now());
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

notify pgrst,'reload schema';
commit;
