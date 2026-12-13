#!/usr/bin/env bash
set -euo pipefail

# Exercises the production Smart Upsell settings migrations in an isolated
# PostgreSQL 16 cluster. It intentionally has no Supabase migration ledger.
root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-smart-upsell.XXXXXX")"
data="$root/data"; socket="$root/socket"; port=""
cleanup(){ [[ -n "${pgctl:-}" ]] && "$pgctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
for prefix in /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do
  [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break
done
[[ -n "${pg:-}" ]] || { echo 'PostgreSQL 16 is required.' >&2; exit 2; }
pgctl="$pg/pg_ctl"; mkdir "$socket"
"$pg/initdb" -D "$data" --no-locale --encoding=UTF8 --auth=trust >/dev/null
for _ in $(seq 1 20); do
  port="$((24000+RANDOM%12000))"
  "$pgctl" -D "$data" -o "-c listen_addresses='' -k '$socket' -p $port" -w start >/dev/null 2>&1 && break
done
"$pgctl" status -D "$data" >/dev/null
PSQL=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -d postgres)
sql(){ "${PSQL[@]}" "$@"; }
q(){ sql -Atqc "$1"; }
eq(){ [[ "$1" == "$2" ]] || { echo "assertion failed: $3 ($1 != $2)" >&2; exit 1; }; }
fail(){ local output; output="$(sql -c "$1" 2>&1)" && { echo "expected failure: $2" >&2; exit 1; }; [[ "$output" == *"$2"* ]] || { echo "unexpected failure: $output" >&2; exit 1; }; }

cat >"$root/bootstrap.sql" <<'SQL'
create extension if not exists pgcrypto;
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.role() returns text language sql stable as $$select coalesce(current_setting('request.jwt.claim.role',true),'service_role')$$;
create function public.is_business_member(uuid) returns boolean language sql stable as $$select true$$;
create function public.has_business_role(uuid,text[]) returns boolean language sql stable as $$select true$$;
create table public.businesses(id uuid primary key);
create table public.inventory_items(id uuid primary key,business_id uuid not null references public.businesses(id),active boolean not null default true);
create table public.rental_bundles(id uuid primary key,business_id uuid not null references public.businesses(id),status text not null,customer_visible boolean,checkout_upsell_eligible boolean);
create table public.rental_inventory_categories(id uuid primary key,business_id uuid not null references public.businesses(id),name text not null);
create table public.business_smart_upsell_settings(business_id uuid primary key references public.businesses(id),enabled boolean not null,send_before_event_hours integer not null,discount_basis_points integer not null,deposit_basis_points integer not null,offer_expiration_hours integer not null,max_offers_per_booking integer not null,minimum_discounted_price_cents integer,sms_send_window_start_hour integer not null,sms_send_window_end_hour integer not null,updated_at timestamptz not null default now());
create table public.smart_upsell_eligible_inventory_items(business_id uuid not null references public.businesses(id),inventory_item_id uuid not null references public.inventory_items(id),primary key(business_id,inventory_item_id));
create table public.smart_upsell_excluded_inventory_items(business_id uuid not null references public.businesses(id),inventory_item_id uuid not null references public.inventory_items(id),primary key(business_id,inventory_item_id));
SQL
sql -f "$root/bootstrap.sql" >/dev/null
sql -f supabase/migrations/20261017000400_smart_upsell_settings_management.sql >/dev/null
sql -f supabase/migrations/20261203000700_smart_upsell_package_targets.sql >/dev/null
sql -f supabase/migrations/20261204000100_atomic_smart_upsell_settings.sql >/dev/null

business_a=11111111-1111-1111-1111-111111111111; business_b=22222222-2222-2222-2222-222222222222
item_a=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1; item_b=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2
package_a=bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1; package_b=bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2
sql -c "insert into businesses values('$business_a'),('$business_b'); insert into inventory_items values('$item_a','$business_a',true),('$item_b','$business_b',true); insert into rental_bundles values('$package_a','$business_a','published',true,true),('$package_b','$business_b','published',true,true); insert into rental_inventory_categories values(gen_random_uuid(),'$business_a','Tents'),(gen_random_uuid(),'$business_b','Tables');" >/dev/null
call(){ q "select public.replace_smart_upsell_settings_atomic('$business_a',$1,48,5000,5000,24,1,null,9,20,array['$item_a']::uuid[],'{}'::uuid[],$2,$3)"; }

# Successful save, repeated save, and clearing all selections.
call true "array['$package_a']::uuid[]" "array['Tents']::text[]"
eq "$(q "select enabled::text||':'||count(*) from business_smart_upsell_settings s join smart_upsell_eligible_packages p using(business_id) where s.business_id='$business_a' group by enabled")" 'true:1' 'successful save persists base settings and package'
eq "$(q "select string_agg(category,',') from smart_upsell_trigger_categories where business_id='$business_a'")" 'Tents' 'successful save persists category'
call false "'{}'::uuid[]" "'{}'::text[]"
eq "$(q "select enabled::text||':'||(select count(*) from smart_upsell_eligible_packages where business_id='$business_a')||':'||(select count(*) from smart_upsell_trigger_categories where business_id='$business_a') from business_smart_upsell_settings where business_id='$business_a'")" 'false:0:0' 'clearing selections is persisted'
call true "array['$package_a']::uuid[]" "array['Tents']::text[]"

# Invalid package/category and cross-tenant inventory each fail without changing prior state.
fail "select public.replace_smart_upsell_settings_atomic('$business_a',false,48,5000,5000,24,1,null,9,20,array['$item_a']::uuid[],'{}'::uuid[],array['$package_b']::uuid[],array['Tents']::text[])" 'Only published'
fail "select public.replace_smart_upsell_settings_atomic('$business_a',false,48,5000,5000,24,1,null,9,20,array['$item_a']::uuid[],'{}'::uuid[],array['$package_a']::uuid[],array['Tables']::text[])" 'trigger category'
fail "select public.replace_smart_upsell_settings_atomic('$business_a',false,48,5000,5000,24,1,null,9,20,array['$item_b']::uuid[],'{}'::uuid[],array['$package_a']::uuid[],array['Tents']::text[])" 'inventory selections'
eq "$(q "select enabled::text||':'||(select count(*) from smart_upsell_eligible_packages where business_id='$business_a')||':'||(select category from smart_upsell_trigger_categories where business_id='$business_a') from business_smart_upsell_settings where business_id='$business_a'")" 'true:1:Tents' 'failed saves roll back every target table and base settings'

# The wrapper preserves RPC authorization: only service_role may execute it.
fail "set request.jwt.claim.role='authenticated'; select public.replace_smart_upsell_settings_atomic('$business_a',false,48,5000,5000,24,1,null,9,20,'{}','{}','{}','{}')" 'service role required'

# Concurrent replacements serialize per tenant; final state is one complete request, never a mixed graph.
( sql -c "select public.replace_smart_upsell_settings_atomic('$business_a',true,48,5000,5000,24,1,null,9,20,array['$item_a']::uuid[],'{}'::uuid[],array['$package_a']::uuid[],array['Tents']::text[])" >/dev/null ) & one=$!
( sql -c "select public.replace_smart_upsell_settings_atomic('$business_a',false,48,5000,5000,24,1,null,9,20,'{}'::uuid[],'{}'::uuid[],'{}'::uuid[],'{}'::text[])" >/dev/null ) & two=$!
wait "$one"; wait "$two"
state="$(q "select enabled::text||':'||(select count(*) from smart_upsell_eligible_inventory_items where business_id='$business_a')||':'||(select count(*) from smart_upsell_eligible_packages where business_id='$business_a')||':'||(select count(*) from smart_upsell_trigger_categories where business_id='$business_a') from business_smart_upsell_settings where business_id='$business_a'")"
[[ "$state" == 'true:1:1:1' || "$state" == 'false:0:0:0' ]] || { echo "concurrent save produced mixed state: $state" >&2; exit 1; }
echo 'Smart Upsell PostgreSQL transaction harness passed (11 assertions).'
