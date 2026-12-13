#!/usr/bin/env bash
set -euo pipefail
root="$(mktemp -d)"
pg_bin="${PG_BIN_DIR:-}"
[[ -n "$pg_bin" && -x "$pg_bin/psql" ]] || { echo "PostgreSQL tools required" >&2; exit 2; }
socket="$root/socket"; mkdir "$socket"; port=$((54330 + RANDOM % 200))
"$pg_bin/initdb" -D "$root/data" -A trust --no-locale -U postgres >/dev/null
"$pg_bin/pg_ctl" -D "$root/data" -l "$root/postgres.log" -o "-c listen_addresses='' -k '$socket' -p $port -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" -w start >/dev/null
trap '"$pg_bin/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
psql=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres)

"${psql[@]}" <<'SQL'
create schema auth;
create extension pgcrypto;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create table businesses(id uuid primary key);
create table business_members(business_id uuid,user_id uuid,primary key(business_id,user_id));
create table mobile_device_registrations(id uuid primary key default gen_random_uuid(),business_id uuid not null,user_id uuid not null,expo_push_token text not null,installation_id text,is_active boolean not null default true,updated_at timestamptz not null default now(),deactivated_at timestamptz);
create table customer_messages(business_id uuid not null,id uuid not null,primary key(business_id,id));
create table inbound_message_push_outbox(id uuid primary key,business_id uuid not null,message_id uuid not null,device_registration_id uuid not null,status text not null default 'pending',retry_count integer not null default 0,lease_owner text,lease_expires_at timestamptz,next_attempt_at timestamptz not null default now(),provider_outcome jsonb not null default '{}',created_at timestamptz not null default now(),updated_at timestamptz not null default now(),submission_started_at timestamptz,submission_token uuid);
alter table mobile_device_registrations enable row level security;
alter table inbound_message_push_outbox enable row level security;
insert into businesses values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into customer_messages values('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');
insert into mobile_device_registrations(id,business_id,user_id,expo_push_token,installation_id) values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001','ExpoToken-111111111111111111','installation-1');
insert into business_members values('00000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001');

create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.is_business_member(p_business_id uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select exists(select 1 from business_members where business_id=p_business_id and user_id=auth.uid()) $$;

create or replace function public.register_mobile_device(p_business_id uuid,p_expo_push_token text,p_installation_id text default null) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$ declare v_id uuid; begin if auth.uid() is null or not public.is_business_member(p_business_id) then raise exception 'Permission denied' using errcode='42501'; end if; insert into mobile_device_registrations(business_id,user_id,expo_push_token,installation_id) values(p_business_id,auth.uid(),p_expo_push_token,p_installation_id) returning id into v_id; return v_id; end $$;
create or replace function public.deactivate_mobile_devices(p_business_id uuid,p_expo_push_token text default null) returns void language plpgsql security definer set search_path=public,pg_temp as $$ begin if auth.uid() is null or not public.is_business_member(p_business_id) then raise exception 'Permission denied' using errcode='42501'; end if; update mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now() where business_id=p_business_id and user_id=auth.uid() and is_active and (p_expo_push_token is null or expo_push_token=p_expo_push_token); end $$;
create or replace function public.enqueue_inbound_message_push_intents(p_business_id uuid,p_message_id uuid) returns integer language sql security definer set search_path=public,pg_temp as $$ insert into inbound_message_push_outbox(business_id,message_id,device_registration_id) select p_business_id,p_message_id,id from mobile_device_registrations where business_id=p_business_id and is_active returning 1 $$;
create or replace function public.claim_inbound_message_push_outbox(p_limit integer,p_lease_owner text) returns setof inbound_message_push_outbox language sql security definer set search_path=public,pg_temp as $$ update inbound_message_push_outbox set status='processing',lease_owner=p_lease_owner,lease_expires_at=now()+interval '5 minutes' where id in (select id from inbound_message_push_outbox where status='pending' limit p_limit) returning * $$;
create or replace function public.reconcile_recent_inbound_message_push_intents(p_limit integer) returns integer language sql security definer set search_path=public,pg_temp as $$ select p_limit $$;
create or replace function public.begin_inbound_message_push_submission(p_id uuid,p_lease_owner text,p_submission_token uuid) returns boolean language sql security definer set search_path=public,pg_temp as $$ update inbound_message_push_outbox set submission_started_at=now(),submission_token=p_submission_token where id=p_id and status='processing' and lease_owner=p_lease_owner returning true $$;
create or replace function public.complete_inbound_message_push_submission(p_id uuid,p_lease_owner text,p_submission_token uuid,p_status text,p_extra jsonb default '{}') returns boolean language sql security definer set search_path=public,pg_temp as $$ update inbound_message_push_outbox set status=p_status,lease_owner=null,lease_expires_at=null,provider_outcome=p_extra where id=p_id and lease_owner=p_lease_owner and submission_token=p_submission_token returning true $$;
create or replace function public.quarantine_expired_inbound_message_push_submissions() returns integer language sql security definer set search_path=public,pg_temp as $$ with x as (update inbound_message_push_outbox set status='uncertain',lease_owner=null,lease_expires_at=null where status='processing' and lease_expires_at<now() returning 1) select count(*)::integer from x $$;
SQL

"${psql[@]}" -f supabase/migrations/20261208000401_mobile_push_rpc_privilege_hardening.sql >/dev/null
"${psql[@]}" <<'SQL'
do $$ declare n integer; r record; begin
  with expected(name,args) as (values
    ('enqueue_inbound_message_push_intents','uuid uuid'),
    ('claim_inbound_message_push_outbox','integer text'),
    ('reconcile_recent_inbound_message_push_intents','integer'),
    ('begin_inbound_message_push_submission','uuid text uuid'),
    ('complete_inbound_message_push_submission','uuid text uuid text jsonb'),
    ('quarantine_expired_inbound_message_push_submissions',''))
  select count(*) into n
  from pg_proc p
  join pg_namespace ns on ns.oid=p.pronamespace
  join expected e on e.name=p.proname and e.args=replace(oidvectortypes(p.proargtypes),', ',' ')
  where ns.nspname='public';
  if n<>6 then raise exception 'expected six worker RPCs, found %',n; end if;
  for r in
    with expected(name,args) as (values
      ('enqueue_inbound_message_push_intents','uuid uuid'),
      ('claim_inbound_message_push_outbox','integer text'),
      ('reconcile_recent_inbound_message_push_intents','integer'),
      ('begin_inbound_message_push_submission','uuid text uuid'),
      ('complete_inbound_message_push_submission','uuid text uuid text jsonb'),
      ('quarantine_expired_inbound_message_push_submissions',''))
    select p.oid
    from pg_proc p
    join pg_namespace ns on ns.oid=p.pronamespace
    join expected e on e.name=p.proname and e.args=replace(oidvectortypes(p.proargtypes),', ',' ')
    where ns.nspname='public'
  loop
    if exists(select 1 from aclexplode(coalesce((select proacl from pg_proc where oid=r.oid),acldefault('f',(select proowner from pg_proc where oid=r.oid)))) a where a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'PUBLIC execute remains for %',r.oid::regprocedure; end if;
    if has_function_privilege('anon',r.oid,'execute') or has_function_privilege('authenticated',r.oid,'execute') or not has_function_privilege('service_role',r.oid,'execute') then raise exception 'effective privilege mismatch for %',r.oid::regprocedure; end if;
  end loop;
  if not has_function_privilege('authenticated','public.register_mobile_device(uuid,text,text)','execute') or not has_function_privilege('authenticated','public.deactivate_mobile_devices(uuid,text)','execute') then raise exception 'authenticated device privileges were not preserved'; end if;
end $$;
set role authenticated; set request.jwt.claim.sub='90000000-0000-0000-0000-000000000001';
select public.register_mobile_device('00000000-0000-0000-0000-000000000001','ExpoToken-222222222222222222','installation-2');
do $$ begin perform public.deactivate_mobile_devices('00000000-0000-0000-0000-000000000001','ExpoToken-222222222222222222'); begin perform public.deactivate_mobile_devices('00000000-0000-0000-0000-000000000002',null); raise exception 'cross-tenant deactivation was accepted'; exception when sqlstate '42501' then null; end; end $$;
reset role; select 'mobile push RPC privilege hardening integration passed';
SQL
