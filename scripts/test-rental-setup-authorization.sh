#!/usr/bin/env bash
set -euo pipefail

root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-rental-setup.XXXXXX")"
data="$root/data"
socket="$root/socket"
port=$((55000 + RANDOM % 1000))
cleanup(){ "$pg_ctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
pg_ctl="$(command -v pg_ctl || true)"
psql_bin="$(command -v psql || true)"
initdb_bin="$(command -v initdb || true)"
[[ -n "$pg_ctl" && -n "$psql_bin" && -n "$initdb_bin" ]] || { echo "PostgreSQL 16 tools required" >&2; exit 2; }
mkdir -p "$socket"
"$initdb_bin" -D "$data" -A trust --no-locale -U postgres >/dev/null
"$pg_ctl" -D "$data" -o "-k $socket -p $port -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" -w start >/dev/null
sql(){ "$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres "$@"; }

sql <<'SQL'
create role authenticated nologin;
create role anon nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select coalesce(current_setting('request.jwt.claim.role',true),'anon')$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('email',current_setting('request.jwt.claim.email',true),'email_confirmed_at',current_setting('request.jwt.claim.email_confirmed_at',true))$$;
create table public.businesses(id uuid primary key);
create table public.business_billing_settings(business_id uuid primary key);
create table public.job_addon_catalog(id uuid primary key);
create table public.business_members(business_id uuid,user_id uuid,role text,primary key(business_id,user_id));
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles))$$;
create function public.is_business_member(p_business_id uuid) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid())$$;
create function public.is_servonas_platform_admin() returns boolean language sql stable security definer set search_path=public as $$select coalesce(auth.jwt()->>'email','') ~* '^[^@\s]+@servonas[.]com$' and nullif(auth.jwt()->>'email_confirmed_at','') is not null$$;
grant usage on schema public to authenticated,anon;
grant execute on function public.has_business_role(uuid,text[]) to authenticated;
grant execute on function public.is_business_member(uuid) to authenticated;
grant execute on function public.is_servonas_platform_admin() to authenticated;
insert into public.businesses values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('cb25acc0-3623-4c06-9041-89a88f4ad6ed');
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','admin'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','employee'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000014','owner');
SQL
sql -f supabase/migrations/20261203001000_rental_setup_service.sql
sql -f supabase/migrations/20261203001100_rental_setup_product_overrides.sql
sql -f supabase/migrations/20261204000500_atomic_rental_setup_pricing_save.sql
sql -f supabase/migrations/20261204000600_fix_rental_setup_authorization.sql
sql -f supabase/migrations/20261204000700_harden_rental_setup_pricing_save.sql
sql -f supabase/migrations/20261215000700_jira8_tax_classification_catalog.sql
sql -f supabase/migrations/20261216170000_jira39_package_setup_setting.sql
sql <<'SQL'
do $$ begin
 if (select allow_package_setup from public.rental_setup_service_settings where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed') is distinct from false then raise exception 'Copper State package restriction was not preserved'; end if;
end $$;
-- The RPC must not depend on caller table write grants. Reads remain RLS-gated.
grant select on public.rental_setup_service_settings to authenticated;
set role authenticated;
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000011';
select (public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{"Tables":300,"Chairs":50}'::jsonb,array['00000000-0000-0000-0000-000000000111','00000000-0000-0000-0000-000000000222']::uuid[],'{"00000000-0000-0000-0000-000000000111":999,"00000000-0000-0000-0000-000000000222":888}'::jsonb)).minimum_charge_cents=1500;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000012';
select (public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{"Tables":300,"Chairs":50}'::jsonb,array['00000000-0000-0000-0000-000000000111']::uuid[],'{}'::jsonb)).prices_by_category @> '{"Tables":300}'::jsonb;
select (public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{"Tables":300,"Chairs":50}'::jsonb,array[]::uuid[],'{}'::jsonb,null,null,true)).allow_package_setup;
do $$ begin
 if (select allow_package_setup from public.rental_setup_service_settings where business_id='00000000-0000-0000-0000-000000000001') is distinct from true then raise exception 'owner/admin package setup toggle did not persist'; end if;
end $$;
select product_overrides='{"00000000-0000-0000-0000-000000000222":888}'::jsonb from public.rental_setup_service_settings where business_id='00000000-0000-0000-0000-000000000001';
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000013';
do $$ begin perform public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}'::jsonb,array[]::uuid[],'{}'::jsonb,null,null,false); raise exception 'employee changed package setup'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}','{}','{}'); raise exception 'employee was authorized'; exception when insufficient_privilege then null; end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000014';
do $$ begin perform public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}'::jsonb,array[]::uuid[],'{}'::jsonb,null,null,false); raise exception 'cross-tenant owner changed package setup'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}','{}','{}'); raise exception 'cross-tenant user was authorized'; exception when insufficient_privilege then null; end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000015';
do $$ begin perform public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}','{}','{}'); raise exception 'anonymous user was authorized'; exception when insufficient_privilege then null; end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000099';
set request.jwt.claim.email='attacker@servonas.com';
set request.jwt.claim.email_confirmed_at='';
do $$ begin perform public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}','{}','{}'); raise exception 'spoofed admin was authorized'; exception when insufficient_privilege then null; end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000099';
set request.jwt.claim.email='admin@servonas.com';
set request.jwt.claim.email_confirmed_at='2026-12-04T00:00:00Z';
select (public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{"Tables":300,"Chairs":50}'::jsonb,array[]::uuid[],'{}'::jsonb)).business_id='00000000-0000-0000-0000-000000000001';
select business_id,minimum_charge_cents,prices_by_category from public.rental_setup_service_settings;
SQL

if sql -Atqc "reset role; set role anon; set request.jwt.claim.role='anon'; select public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}','{}','{}')" >/dev/null 2>&1; then
  echo "anonymous user was authorized" >&2; exit 1
fi
if sql -Atqc "reset role; set role anon; set request.jwt.claim.role='anon'; select public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{}'::jsonb,array[]::uuid[],'{}'::jsonb,null,null,true)" >/dev/null 2>&1; then
  echo "anonymous user changed package setup" >&2; exit 1
fi
save_concurrent(){ sql -Atqc "set role authenticated; set request.jwt.claim.role='authenticated'; set request.jwt.claim.sub='$1'; select public.save_rental_setup_service_settings('00000000-0000-0000-0000-000000000001',true,'Setup',null,1500,'{\"Tables\":$2,\"Chairs\":50}'::jsonb,array[]::uuid[],'{}'::jsonb)" >/dev/null; }
save_concurrent 00000000-0000-0000-0000-000000000011 301 & first=$!
save_concurrent 00000000-0000-0000-0000-000000000012 302 & second=$!
wait "$first" "$second"
sql -Atqc "select prices_by_category->>'Tables' in ('301','302') and prices_by_category->>'Chairs'='50' from public.rental_setup_service_settings where business_id='00000000-0000-0000-0000-000000000001'" | grep -qx t
echo "rental setup authorization and persistence: PASS"
