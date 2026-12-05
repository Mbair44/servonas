#!/usr/bin/env bash
set -euo pipefail
pg=""
for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do
 [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break
done
[[ -n "$pg" ]] || { echo "PostgreSQL 16 is required." >&2; exit 2; }
root="$(mktemp -d /private/tmp/servonas-push-reconciliation.XXXXXX)"; socket="$root/socket"; port=$((20000 + RANDOM % 10000)); mkdir "$socket"
cleanup(){ "$pg/pg_ctl" -D "$root/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
"$pg/initdb" -D "$root/data" -A trust -U postgres >/dev/null
"$pg/pg_ctl" -D "$root/data" -o "-k '$socket' -p $port" -w start >/dev/null
psql=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres)
"${psql[@]}" <<'SQL' >/dev/null
create extension pgcrypto;
create schema auth; create role anon; create role authenticated; create role service_role;
create table auth.users(id uuid primary key);
create table public.businesses(id uuid primary key,name text);
create table public.employees(id uuid primary key,business_id uuid not null,auth_user_id uuid,is_active boolean not null default true,unique(business_id,id));
create table public.business_members(business_id uuid not null,user_id uuid not null,role text not null,primary key(business_id,user_id));
create table public.customer_messages(id uuid primary key,business_id uuid not null,direction text not null,provider text,created_at timestamptz not null default now(),unique(business_id,id));
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.is_business_member(p_business_id uuid) returns boolean language sql stable as $$ select true $$;
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable as $$ select true $$;
SQL
"${psql[@]}" -f supabase/migrations/20261119000400_mobile_push_notification_foundation.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261201000100_mobile_push_delivery_idempotency.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261204000100_mobile_push_installation_delivery_guard.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261205000100_mobile_push_production_reconciliation.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261205000100_mobile_push_production_reconciliation.sql >/dev/null
result="$("${psql[@]}" -At <<'SQL'
select format('%s:%s:%s:%s',
 (select count(*) from information_schema.columns where table_schema='public' and table_name='inbound_message_push_outbox' and column_name='trace_id'),
 (select has_function_privilege('anon','public.claim_inbound_message_push_outbox(integer,text)','execute')),
 (select has_function_privilege('authenticated','public.claim_inbound_message_push_outbox(integer,text)','execute')),
 (select has_function_privilege('service_role','public.claim_inbound_message_push_outbox(integer,text)','execute')));
SQL
)"
[[ "$result" == "1:f:f:t" ]] || { echo "unexpected reconciliation result: $result" >&2; exit 1; }
echo "mobile push production reconciliation: PASS"
