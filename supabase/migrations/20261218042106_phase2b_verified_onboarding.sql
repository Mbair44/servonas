-- Opt-in state for the new rental onboarding experience. Existing tenants are
-- untouched until an owner explicitly opts in.
create table public.customer_onboarding (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 initial_user_id uuid unique references auth.users(id) on delete set null,
 journey text not null check(journey in ('new','migrate','external')),
 current_step integer not null default 2 check(current_step between 1 and 5),
 skipped_tasks text[] not null default '{}',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(skipped_tasks <@ array['logo','domain','payments']::text[])
);
alter table public.customer_onboarding enable row level security;
revoke all on public.customer_onboarding from public,anon,authenticated;
grant select on public.customer_onboarding to authenticated;
create policy customer_onboarding_member_read on public.customer_onboarding
 for select to authenticated using(public.is_business_member(business_id));

-- Same transaction and pilot entitlement convention as guided provisioning.
-- The authenticated identity is obtained from Auth, never from form fields.
create function public.provision_customer_onboarding(p_name text,p_journey text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 verified_email text;
 existing uuid;
 b public.businesses%rowtype;
 new_slug text;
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
 update public.businesses set display_name=btrim(p_name),timezone='UTC' where id=b.id;
 if p_journey<>'external' then
  insert into public.business_website_settings(business_id,public_slug,status,template_key,hero_heading,request_service_enabled,booking_enabled,updated_by)
  values(b.id,b.slug,'draft','modern',b.name,false,false,uid);
 end if;
 insert into public.customer_onboarding(business_id,initial_user_id,journey,current_step)
 values(b.id,uid,p_journey,case when p_journey='external' then 4 else 2 end);
 return b.id;
end $$;

-- Existing businesses opt in explicitly. No entitlement or website mutations.
create function public.opt_in_customer_onboarding(p_business_id uuid,p_journey text)
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not exists(select 1 from auth.users where id=uid and email_confirmed_at is not null)
  or not exists(select 1 from public.business_members where business_id=p_business_id and user_id=uid and role='owner') then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 if p_journey is null or p_journey not in ('new','migrate','external') then
  raise exception 'Invalid journey' using errcode='22023';
 end if;
 insert into public.customer_onboarding(business_id,journey,current_step)
 values(p_business_id,p_journey,case when p_journey='external' then 4 else 2 end)
 on conflict(business_id) do nothing;
 return p_business_id;
end $$;

create function public.save_customer_onboarding(p_business_id uuid,p_step integer,p_skipped text[])
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.business_members
  where business_id=p_business_id and user_id=auth.uid() and role in ('owner','admin')) then
  raise exception 'Workspace access required' using errcode='42501';
 end if;
 -- Phase 2B only exposes business setup and the next-step checkpoint.
 if p_step is null or p_step not in (2,4) or p_skipped is null
  or not (p_skipped <@ array['logo','domain','payments']::text[]) then
  raise exception 'Invalid onboarding state' using errcode='22023';
 end if;
 update public.customer_onboarding set current_step=p_step,skipped_tasks=p_skipped,updated_at=now()
 where business_id=p_business_id and p_step=case when journey='external' then 4 else 2 end;
 if not found then raise exception 'Onboarding not enabled' using errcode='42501'; end if;
end $$;
revoke all on function public.provision_customer_onboarding(text,text),
 public.opt_in_customer_onboarding(uuid,text),public.save_customer_onboarding(uuid,integer,text[]) from public,anon,authenticated;
grant execute on function public.provision_customer_onboarding(text,text),
 public.opt_in_customer_onboarding(uuid,text),public.save_customer_onboarding(uuid,integer,text[]) to authenticated;
