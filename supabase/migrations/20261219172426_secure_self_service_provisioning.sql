begin;

-- The canonical setup RPC calls this base function as its definer.
-- Clients must never invoke the legacy Pilot-producing provisioners directly.
revoke all on function public.create_business_workspace(text,text,text,text,text,jsonb)
 from public,anon,authenticated,service_role;
revoke all on function public.create_guided_business_workspace(text,text,text,text,text,text,text,text,text,text,text,text,text)
 from public,anon,authenticated,service_role;
revoke insert on public.businesses from public,anon,authenticated;

-- Gate even idempotent calls at the public boundary. The existing implementation
-- retains identity validation, the per-user lock and transactional creation.
alter function public.provision_customer_onboarding(text,text) rename to provision_customer_onboarding_internal;
revoke all on function public.provision_customer_onboarding_internal(text,text) from public,anon,authenticated,service_role;
-- Internal base creation no longer grants Pilot. The verified caller assigns
-- the intended entitlement in the same transaction.
create or replace function public.create_business_workspace(p_name text,p_slug text,p_email text,p_business_model text,p_primary_color text,p_enabled_modules jsonb)
returns public.businesses language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); b public.businesses;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then
  raise exception 'Verified email required' using errcode='42501';
 end if;
 insert into public.businesses(name,slug,owner_user_id,business_model,email,primary_color,enabled_modules,onboarding_completed_at)
 values(btrim(p_name),lower(btrim(p_slug)),u,p_business_model,nullif(btrim(p_email),''),coalesce(nullif(p_primary_color,''),'#2563eb'),coalesce(p_enabled_modules,'[]'::jsonb),null)
 returning * into b;
 insert into public.business_members(business_id,user_id,role) values(b.id,u,'owner');
 insert into public.business_onboarding_states(business_id,status,current_step,completed_steps,started_at,updated_by)
 values(b.id,'in_progress',1,'{}',now(),u);
 insert into public.business_onboarding_audit_events(business_id,event_type,actor_user_id,status,metadata)
 values(b.id,'started',u,'in_progress',jsonb_build_object('current_step',1));
 return b;
end $$;

-- Phase 2C: additive setup state; existing businesses are not backfilled.
create or replace function public.provision_customer_onboarding_internal(p_name text,p_journey text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 verified_email text;
 existing uuid;
 b public.businesses%rowtype;
 new_slug text;
 starter_id uuid;
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select email into verified_email from auth.users where id=uid and email_confirmed_at is not null;
 if verified_email is null then raise exception 'Verified email required' using errcode='42501'; end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 120
  or p_journey is null or p_journey not in ('new','migrate','external') then
  raise exception 'Invalid business setup' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,2402));
 select business_id into existing from public.customer_onboarding where initial_user_id=uid;
 if found then
  if not exists(select 1 from public.business_members where business_id=existing and user_id=uid and role='owner') then
   raise exception 'Workspace ownership changed' using errcode='42501';
  end if;
  return existing;
 end if;
 if exists(select 1 from public.business_members where user_id=uid)
  or exists(select 1 from public.businesses where owner_user_id=uid and is_deleted=false) then
  raise exception 'Choose an existing workspace to opt in' using errcode='42501';
 end if;
 if not exists(select 1 from public.secure_foundation_rollout_control where id=true and paused=false) then
  raise exception 'Workspace setup temporarily paused' using errcode='42501';
 end if;
 new_slug:=trim(both '-' from left(regexp_replace(lower(btrim(p_name)),'[^a-z0-9]+','-','g'),40));
 if new_slug='' then new_slug:='rental'; end if;
 new_slug:=new_slug||'-'||left(replace(gen_random_uuid()::text,'-',''),20);
 -- Reuse the existing workspace provisioner, including its membership,
 -- onboarding state, entitlement and audit records, in this transaction.
 select * into b from public.create_business_workspace(btrim(p_name),new_slug,lower(verified_email),
  'rentals','#2563eb','["inventory","customers"]'::jsonb);
 -- Assign Starter directly, without a temporary Pilot entitlement.
 insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,created_by,updated_by)
 values(b.id,'starter','active','system','{"provisioned_by":"self_service"}',uid,uid) returning id into starter_id;
 insert into public.business_entitlement_audit_events(business_id,entitlement_id,event_type,actor_user_id,entitlement_key,status,metadata)
 values(b.id,starter_id,'provisioned',uid,'starter','active','{"provisioned_by":"self_service"}');
 update public.businesses set display_name=btrim(p_name),industry_profile='party_rental',operating_model='rental_inventory' where id=b.id;
 if p_journey<>'external' then
  insert into public.business_website_settings(business_id,public_slug,status,template_key,hero_heading,request_service_enabled,booking_enabled,updated_by)
  values(b.id,b.slug,'draft','modern',b.name,false,false,uid);
 end if;
 insert into public.customer_onboarding(business_id,initial_user_id,journey,current_step)
 values(b.id,uid,p_journey,case when p_journey='external' then 4 else 2 end);
 return b.id;
end $$;

create function public.provision_customer_onboarding(p_name text,p_journey text,p_slug text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v_slug text:=nullif(regexp_replace(lower(btrim(p_slug)),'-+$',''),''); v_existing uuid; v_business uuid;
begin
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then
  raise exception 'Verified email required' using errcode='42501';
 end if;
 perform public.require_self_service_rollout();
 if v_slug is not null and (length(v_slug)>64 or v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$') then
  raise exception 'Invalid workspace URL' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,2402));
 select business_id into v_existing from public.customer_onboarding where initial_user_id=u;
 v_business:=public.provision_customer_onboarding_internal(p_name,p_journey);
 -- Never rename an existing workspace on a retry.
 if v_existing is null and v_slug is not null then
  update public.businesses set slug=v_slug where id=v_business;
 end if;
 return v_business;
end $$;
revoke all on function public.provision_customer_onboarding(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.provision_customer_onboarding(text,text,text) to authenticated;

-- Preserve the specialized website-first engine behind a verified, gated wrapper.
alter function public.create_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text)
 rename to create_website_first_workspace_internal;
revoke all on function public.create_website_first_workspace_internal(text,text,text,text,text,text,text,text,text[],text,text,text,text)
 from public,anon,authenticated,service_role;
revoke all on function public.create_anonymous_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text)
 from public,anon,authenticated,service_role;

create function public.require_self_service_rollout()
returns void language plpgsql security definer set search_path='' as $$
declare v_paused boolean;
begin
 select paused into v_paused from public.secure_foundation_rollout_control where id=true for share;
 if not found or v_paused is distinct from false then
  raise exception 'Workspace setup temporarily paused' using errcode='42501';
 end if;
end $$;
revoke all on function public.require_self_service_rollout() from public,anon,authenticated,service_role;

-- Only transition the Pilot row created by the website-first provisioner.
create function public.finalize_self_service_starter(p_business uuid,p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_pilot uuid; v_starter uuid;
begin
 perform 1 from public.businesses where id=p_business and owner_user_id=p_user and is_deleted=false for update;
 if not found or not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null)
  or not exists(select 1 from public.business_members where business_id=p_business and user_id=p_user and role='owner') then
  raise exception 'Verified owner required' using errcode='42501';
 end if;
 select id into strict v_pilot from public.business_entitlements
 where business_id=p_business and entitlement_key='pilot' and source='pilot' and status='active'
 and metadata->>'provisioned_by'='website_first_onboarding' for update;
 update public.business_entitlements set status='superseded',version=version+1,updated_at=now(),updated_by=p_user where id=v_pilot;
 insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,created_by,updated_by)
 values(p_business,'starter','active','system','{"provisioned_by":"self_service"}',p_user,p_user) returning id into v_starter;
 update public.business_entitlements set superseded_by_entitlement_id=v_starter where id=v_pilot;
 insert into public.business_entitlement_audit_events(business_id,entitlement_id,event_type,actor_user_id,entitlement_key,status,metadata)
 values(p_business,v_pilot,'superseded',p_user,'pilot','superseded','{"reason":"new_self_service_workspace"}'),
 (p_business,v_starter,'provisioned',p_user,'starter','active','{"provisioned_by":"self_service"}');
end $$;
revoke all on function public.finalize_self_service_starter(uuid,uuid) from public,anon,authenticated,service_role;

create function public.create_website_first_workspace(
 p_name text,p_slug text,p_email text,p_phone text,p_city text,p_state text,p_service_area text,
 p_description text,p_services text[],p_source text,p_service_model text,p_domain_preference text,p_domain_name text
) returns public.businesses language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); verified text; b public.businesses;
begin
 select email into verified from auth.users where id=u and email_confirmed_at is not null;
 if verified is null then raise exception 'Verified email required' using errcode='42501'; end if;
 perform public.require_self_service_rollout();
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,2402));
 select x.* into b from public.businesses x join public.business_website_onboarding_states w on w.business_id=x.id
 where x.slug=lower(btrim(p_slug)) and x.owner_user_id=u and x.is_deleted=false
 and x.name=btrim(p_name) and w.source=p_source
 and exists(select 1 from public.business_members m where m.business_id=x.id and m.user_id=u and m.role='owner');
 if found then return b; end if;
 if exists(select 1 from public.business_members where user_id=u)
  or exists(select 1 from public.businesses where owner_user_id=u and is_deleted=false) then
  raise exception 'Choose an existing workspace to opt in' using errcode='42501';
 end if;
 select * into b from public.create_website_first_workspace_internal(p_name,p_slug,verified,p_phone,p_city,p_state,
  p_service_area,p_description,p_services,p_source,p_service_model,p_domain_preference,p_domain_name);
 perform public.finalize_self_service_starter(b.id,u);
 return b;
end $$;
revoke all on function public.create_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.create_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text) to authenticated;

-- The old anonymous allocator creates a business before identity verification.
-- Existing drafts remain claimable through the verified, guarded claim RPC.
revoke all on function public.provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid)
 from public,anon,authenticated,service_role;

-- Anonymous drafts carry no owner. Gate their creation in the database and
-- gate the ownership transition before finalizing the verified owner.
create function public.guard_self_service_draft_rollout()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or (old.claimed_by_user_id is null and new.claimed_by_user_id is not null) then
  perform public.require_self_service_rollout();
 end if;
 return new;
end $$;
revoke all on function public.guard_self_service_draft_rollout() from public,anon,authenticated,service_role;
create trigger guard_self_service_draft_rollout before insert or update of claimed_by_user_id
 on public.website_builder_drafts for each row execute function public.guard_self_service_draft_rollout();

create function public.complete_self_service_draft_entitlement()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.claimed_by_user_id is null and new.claimed_by_user_id is not null then
  perform public.finalize_self_service_starter(new.business_id,new.claimed_by_user_id);
 end if;
 return new;
end $$;
revoke all on function public.complete_self_service_draft_entitlement() from public,anon,authenticated,service_role;
create trigger complete_self_service_draft_entitlement after update of claimed_by_user_id
 on public.website_builder_drafts for each row execute function public.complete_self_service_draft_entitlement();

notify pgrst,'reload schema';
commit;
