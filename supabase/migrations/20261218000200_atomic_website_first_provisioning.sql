-- Reuse the existing workspace provisioner within the same transaction as the
-- draft. A secret token identifies one retryable submission.
create function public.provision_website_builder_draft(
 p_token_hash text,p_request_hash text,p_name text,p_slug text,p_email text,
 p_phone text,p_city text,p_state text,p_service_area text,p_description text,
 p_services text[],p_source text,p_service_model text,p_domain_preference text,
 p_domain_name text,p_acquisition_session_id uuid default null
) returns public.businesses
language plpgsql security definer set search_path='' as $$
declare
 d public.website_builder_drafts%rowtype;
 b public.businesses%rowtype;
begin
 if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
 or p_request_hash is null or p_request_hash !~ '^[a-f0-9]{64}$' then
  raise exception 'Invalid submission token' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_token_hash,0));
 select * into d from public.website_builder_drafts where token_hash=p_token_hash for update;
 if found then
  if d.expires_at<=now() or d.claimed_by_user_id is not null
   or d.metadata->>'request_hash' is distinct from p_request_hash then
   raise exception 'Submission token cannot be reused' using errcode='42501';
  end if;
  select * into b from public.businesses where id=d.business_id and owner_user_id is null and is_deleted=false;
  if not found or exists(select 1 from public.business_members m where m.business_id=b.id) then
   raise exception 'Submission no longer available' using errcode='42501';
  end if;
  return b;
 end if;
 select * into b from public.create_anonymous_website_first_workspace(
  p_name,p_slug,p_email,p_phone,p_city,p_state,p_service_area,p_description,
  p_services,p_source,p_service_model,p_domain_preference,p_domain_name);
 insert into public.website_builder_drafts(token_hash,business_id,source,acquisition_session_id,email,metadata,current_step)
 values(p_token_hash,b.id,p_source,
  (select id from public.website_acquisition_sessions where id=p_acquisition_session_id),
  lower(trim(p_email)),jsonb_build_object('request_hash',p_request_hash,'domain_path',
  case when p_domain_preference='need_domain' then 'new' else 'existing' end),'style');
 if p_domain_preference='need_domain' then
  update public.business_website_onboarding_states w set requested_domain=p_domain_name,
   domain_request_status='availability_check_needed',domain_requested_at=now()
   where w.business_id=b.id and w.source=p_source;
  if not found then raise exception 'Missing website onboarding state'; end if;
 end if;
 return b;
end $$;
revoke all on function public.provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid) to service_role;

-- The original provisioner remains an internal dependency of the definer
-- wrapper. Revoke every overload, including grants inherited through PUBLIC.
do $$
declare f record;
begin
 for f in select p.oid,format('%I.%I(%s)',n.nspname,p.proname,
   pg_get_function_identity_arguments(p.oid)) as signature
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='create_anonymous_website_first_workspace' and p.prokind='f'
 loop
  execute format('revoke all on function %s from public, anon, authenticated',f.signature);
  execute format('grant execute on function %s to service_role',f.signature);
  if has_function_privilege('anon',f.oid,'EXECUTE') or
     has_function_privilege('authenticated',f.oid,'EXECUTE') then
   raise exception 'Inherited client execution privilege remains on %',f.signature;
  end if;
  if exists(select 1 from pg_proc p
   cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   where p.oid=f.oid and a.privilege_type='EXECUTE'
    and a.grantee not in (p.proowner,'service_role'::regrole::oid)) then
   raise exception 'Unexpected execution grant on %',f.signature;
  end if;
 end loop;
 if not found then raise exception 'Missing anonymous workspace provisioner'; end if;
end $$;

-- Fail closed until the matching application and both migrations are live.
-- Only a database operator may change this switch.
create table public.secure_foundation_rollout_control (
 id boolean primary key default true check (id),
 paused boolean not null default true
);
alter table public.secure_foundation_rollout_control enable row level security;
revoke all on public.secure_foundation_rollout_control from public,anon,authenticated,service_role;
grant select on public.secure_foundation_rollout_control to service_role;
insert into public.secure_foundation_rollout_control(id,paused) values(true,true);
