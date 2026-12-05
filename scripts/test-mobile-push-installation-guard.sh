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

result="$("${psql[@]}" -At <<'SQL'
insert into public.businesses values ('00000000-0000-0000-0000-000000000001','Tenant A'),('00000000-0000-0000-0000-000000000002','Tenant B');
insert into auth.users values ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012');
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','manager'),('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','manager');
insert into public.employees values ('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011',true),('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012',true);
insert into public.employee_mobile_notification_preferences(business_id,employee_id,receive_incoming_text_notifications) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000101',true),('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000102',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
select public.register_mobile_device('00000000-0000-0000-0000-000000000001','ExponentPushToken[legacy-token-123456789]',null::text);
select public.register_mobile_device('00000000-0000-0000-0000-000000000001','ExponentPushToken[current-token-123456789]','installation-a');
select public.register_mobile_device('00000000-0000-0000-0000-000000000001','ExponentPushToken[current-replacement-123456]','installation-a');
select public.register_mobile_device('00000000-0000-0000-0000-000000000001','ExponentPushToken[second-device-token-123456]','installation-b');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
select public.register_mobile_device('00000000-0000-0000-0000-000000000001','ExponentPushToken[other-user-device-token-123]','installation-c');
insert into public.customer_messages(id,business_id,direction,provider) values ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000001','inbound','twilio');
select public.enqueue_inbound_message_push_intents('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000201');
select public.enqueue_inbound_message_push_intents('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000201');
select format('%s:%s:%s',
 (select count(*) from public.inbound_message_push_outbox),
 (select count(*) from public.inbound_message_push_outbox o join public.mobile_device_registrations d on d.id=o.device_registration_id where d.installation_id is null),
 (select count(*) from public.mobile_device_registrations where expo_push_token='ExponentPushToken[current-token-123456789]' and is_active));
SQL
)"
[[ "$result" == *$'3:0:0' ]] || { echo "unexpected guard result: $result" >&2; exit 1; }
echo "mobile push installation delivery guard: PASS"
