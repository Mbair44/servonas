-- Phase 3G.1. Additive, disabled by default. No tenant backfill.
begin;
create table public.minimal_registration_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into public.minimal_registration_control(singleton,enabled) values(true,false);
alter table public.minimal_registration_control enable row level security;
revoke all on public.minimal_registration_control from public,anon,authenticated;
grant select on public.minimal_registration_control to service_role;

create table public.minimal_registration_drafts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 business_name text not null default '' check(length(business_name)<=120 and business_name !~ '[[:cntrl:]]'),
 version bigint not null default 1 check(version>0),
 business_id uuid unique references public.businesses(id),
 updated_at timestamptz not null default now()
);
alter table public.minimal_registration_drafts enable row level security;
revoke all on public.minimal_registration_drafts from public,anon,authenticated;
grant select on public.minimal_registration_drafts to authenticated;
create policy own_registration_draft on public.minimal_registration_drafts
 for select to authenticated using(user_id=auth.uid());

create function public.minimal_registration_available() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.minimal_registration_control where singleton and enabled)
 and exists(select 1 from public.secure_foundation_rollout_control where id=true and paused=false)
$$;
revoke all on function public.minimal_registration_available() from public,anon,authenticated,service_role;
grant execute on function public.minimal_registration_available() to authenticated;

create function public.require_minimal_registration() returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then
  raise exception 'Verified email required' using errcode='42501';
 end if;
 perform public.require_self_service_rollout();
 if not exists(select 1 from public.minimal_registration_control where singleton and enabled) then
  raise exception 'Registration temporarily paused' using errcode='42501';
 end if;
 return u;
end $$;
revoke all on function public.require_minimal_registration() from public,anon,authenticated,service_role;

create function public.save_minimal_registration(p_name text,p_expected bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=public.require_minimal_registration(); d public.minimal_registration_drafts;
 n text:=btrim(coalesce(p_name,''));
begin
 if length(n)>120 or n ~ '[[:cntrl:]]' or p_expected is null or p_expected<0 then
  raise exception 'Invalid registration draft' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,2402));
 select * into d from public.minimal_registration_drafts where user_id=u for update;
 if not found then
  if p_expected<>0 then raise exception 'Draft changed' using errcode='40001'; end if;
  insert into public.minimal_registration_drafts(user_id,business_name) values(u,n) returning * into d;
 else
  if d.business_id is not null or d.version<>p_expected then
   raise exception 'Draft changed' using errcode='40001';
  end if;
  update public.minimal_registration_drafts set business_name=n,version=version+1,updated_at=now()
   where user_id=u returning * into d;
 end if;
 return jsonb_build_object('version',d.version);
end $$;

create function public.complete_minimal_registration(p_name text,p_expected bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=public.require_minimal_registration(); d public.minimal_registration_drafts; b uuid;
 n text:=btrim(coalesce(p_name,''));
begin
 if length(n) not between 2 and 120 or n ~ '[[:cntrl:]]' or p_expected is null or p_expected<0 then
  raise exception 'Invalid business name' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,2402));
 select * into d from public.minimal_registration_drafts where user_id=u for update;
 if found and d.business_id is not null then
  if not exists(select 1 from public.business_members where business_id=d.business_id and user_id=u and role='owner') then
   raise exception 'Workspace ownership changed' using errcode='42501';
  end if;
  return d.business_id;
 end if;
 if (d.user_id is null and p_expected<>0) or (d.user_id is not null and d.version<>p_expected) then
  raise exception 'Draft changed' using errcode='40001';
 end if;
 -- The existing provisioner checks rollout, locks the user and assigns Starter.
 -- External avoids creating a website draft or requiring booking/Stripe setup.
 b:=public.provision_customer_onboarding(n,'external',null);
 insert into public.minimal_registration_drafts(user_id,business_name,business_id)
 values(u,n,b)
 on conflict(user_id) do update set business_name=excluded.business_name,business_id=excluded.business_id,
  version=public.minimal_registration_drafts.version+1,updated_at=now();
 return b;
end $$;
revoke all on function public.save_minimal_registration(text,bigint),
 public.complete_minimal_registration(text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.save_minimal_registration(text,bigint),
 public.complete_minimal_registration(text,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
