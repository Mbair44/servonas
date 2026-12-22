#!/usr/bin/env bash
set -euo pipefail

pg=""
for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do
 [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break
done
[[ -n "$pg" ]] || { echo "PostgreSQL 16 is required." >&2; exit 2; }
root="$(mktemp -d /private/tmp/servonas-push-guard.XXXXXX)"
socket="$root/socket"
port=$((20000 + RANDOM % 10000))
mkdir "$socket"
cleanup(){ "$pg/pg_ctl" -D "$root/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
"$pg/initdb" -D "$root/data" -A trust -U postgres >/dev/null
"$pg/pg_ctl" -D "$root/data" -o "-k '$socket' -p $port" -w start >/dev/null
psql=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres)

"${psql[@]}" <<'SQL' >/dev/null
create extension pgcrypto;
create schema auth;
create role anon;
create role authenticated;
create role service_role;
create table auth.users(id uuid primary key);
create table public.businesses(id uuid primary key,name text);
create table public.employees(id uuid primary key,business_id uuid not null,auth_user_id uuid,is_active boolean not null default true,unique(business_id,id));
create table public.business_members(business_id uuid not null,user_id uuid not null,role text not null,primary key(business_id,user_id));
create table public.customer_messages(id uuid primary key,business_id uuid not null,direction text not null,provider text,created_at timestamptz not null default now(),unique(business_id,id));
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.is_business_member(p_business_id uuid) returns boolean language sql stable as $$ select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid()) $$;
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable as $$ select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles)) $$;
SQL
"${psql[@]}" -f supabase/migrations/20261119000400_mobile_push_notification_foundation.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261201000100_mobile_push_delivery_idempotency.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261204000100_mobile_push_installation_delivery_guard.sql >/dev/null

"${psql[@]}" -f supabase/migrations/20261222165205_mobile_push_account_handoff.sql >/dev/null

"${psql[@]}" <<'SQL' >/dev/null
insert into public.businesses values ('00000000-0000-0000-0000-000000000001','Tenant A'),('00000000-0000-0000-0000-000000000002','Tenant B');
insert into auth.users values ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012');
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','manager'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000011','manager'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','manager');
do $$
declare a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012';
 t1 uuid:='00000000-0000-0000-0000-000000000001'; t2 uuid:='00000000-0000-0000-0000-000000000002';
 token text:='ExponentPushToken[synthetic-token-123456]'; inst text:='synthetic-installation-123456789';
begin
 perform set_config('request.jwt.claim.sub',a::text,false);
 perform public.register_mobile_device(t1,token,inst);
 perform public.register_mobile_device(t2,token,inst);
 perform public.register_mobile_device(t1,'ExponentPushToken[old-rotated-token-123456]','synthetic-old-installation-123456789');
 if (select count(*) from public.mobile_device_registrations where expo_push_token=token and is_active)<>2 then raise exception 'same-user workspace registration lost'; end if;
 perform set_config('request.jwt.claim.sub',b::text,false);
 begin
  perform public.handoff_mobile_device(t1,token,inst);
  raise exception 'cross-tenant handoff unexpectedly allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.register_mobile_device(t2,token,inst);
  raise exception 'cross-account registration unexpectedly allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.handoff_mobile_device(t2,token,'wrong-installation-123456789');
  raise exception 'unverified handoff unexpectedly allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.register_mobile_device(t2,'ExponentPushToken[rotated-token-123456789]',inst);
  raise exception 'rotated token bypassed ownership';
 exception when insufficient_privilege then null; end;
 perform public.handoff_mobile_device(t2,'ExponentPushToken[rotated-token-123456789]',inst,true);
 if exists(select 1 from public.mobile_device_registrations where installation_id=inst and is_active) then raise exception 'old registrations survived revoke'; end if;
 begin
  perform public.register_mobile_device(t2,token,inst);
  raise exception 'inactive other-account registration unexpectedly allowed';
 exception when insufficient_privilege then null; end;
 perform public.handoff_mobile_device(t2,token,inst,false);
 if not exists(select 1 from public.mobile_device_registrations where expo_push_token=token and user_id=b and is_active) then raise exception 'new owner missing'; end if;
 perform set_config('request.jwt.claim.sub',a::text,false);
 begin
  perform public.register_mobile_device(t1,token,inst);
  raise exception 'stale account reclaimed token';
 exception when insufficient_privilege then null; end;
 if has_function_privilege('anon','public.handoff_mobile_device(uuid,text,text,boolean)','execute') then raise exception 'anon can handoff'; end if;
end $$;
SQL
echo "mobile push account handoff: PASS"
