#!/usr/bin/env bash
set -euo pipefail

# This is intentionally independent from the pricing harness. It creates a
# local cluster, fixture schema, and database, then removes all of them.
mode="${RENTAL_V2_DB_MODE:-native}"
root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-rental-v2.XXXXXX")"
data="$root/data"; socket="$root/socket"; backend=""; port=""
cleanup(){ [[ "$backend" == native ]] && "$pgctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do
  [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break || true
done
[[ "$mode" == native && -n "${pg:-}" ]] || { echo 'PostgreSQL 16 is required; set PATH=/opt/homebrew/opt/postgresql@16/bin:$PATH' >&2; exit 2; }
backend=native; pgctl="$pg/pg_ctl"; mkdir -p "$socket"
"$pg/initdb" -D "$data" --no-locale --encoding=UTF8 --auth=trust >/dev/null
for n in $(seq 1 20); do
  port="$((21000+RANDOM%15000))"
  "$pgctl" -D "$data" -l "$root/postgres.log" -o "-c listen_addresses='' -k '$socket' -p $port" -w start >/dev/null 2>&1 && break
done
"$pgctl" status -D "$data" >/dev/null 2>&1 || { echo 'Could not start isolated PostgreSQL cluster.' >&2; exit 2; }
PSQL=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -d postgres)
[[ "$("${PSQL[@]}" -Atqc 'show data_directory')" == "$(cd "$data" && pwd -P)" ]]
"${PSQL[@]}" -c 'create database rental_v2_harness' >/dev/null
PSQL=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -d rental_v2_harness)
sql(){ "${PSQL[@]}" "$@"; }
q(){ sql -Atqc "$1"; }
eq(){ [[ "$1" == "$2" ]] || { echo "assertion failed: $3 ($1 != $2)" >&2; exit 1; }; }
expect_fail(){
  local output expected
  case "$2" in
    'quote fingerprint mismatch') expected='different quote' ;;
    'cross tenant item') expected='selected rental items are unavailable' ;;
    'quantity conflict'|'shared resource conflict') expected='already reserved' ;;
    'addon rollback') expected='selected add-ons are unavailable' ;;
    'service-role only') expected='permission denied for function' ;;
    *) return 2 ;;
  esac
  if output="$(sql -c "$1" 2>&1)" || [[ "$output" != *"$expected"* ]]; then
    printf 'Unexpected result for %s: %s\n' "$2" "$output" >&2
    exit 1
  fi
}

cat >"$root/bootstrap.sql" <<'SQL'
create extension if not exists pgcrypto;
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.role() returns text language sql stable as $$select coalesce(current_setting('request.jwt.claim.role',true),'service_role')$$;
create table public.businesses(id uuid primary key);
create table public.inventory_items(id uuid primary key,business_id uuid not null references public.businesses(id),name text not null,daily_price_cents integer not null,active boolean not null default true,allow_quantity boolean not null default true,stock_quantity integer not null default 1,standard_rental_hours_override integer,allow_multi_day_override boolean,additional_day_pricing_type_override text,additional_day_discount_percent_override numeric,additional_day_flat_rate_cents integer,max_rental_days_override integer);
create table public.booking_settings(business_id uuid primary key,timezone text default 'America/Phoenix',buffer_minutes integer default 60,standard_rental_hours integer default 24,allow_multi_day_rentals boolean default true,additional_day_pricing_type text default 'percentage_discount',additional_day_discount_percent numeric default 25,additional_day_flat_rate_cents integer,max_rental_days integer);
create table public.customers(id uuid primary key default gen_random_uuid(),business_id uuid not null,first_name text,last_name text,email text,phone text,is_deleted boolean not null default false,updated_at timestamptz);
create unique index customer_email on public.customers(business_id,(lower(email))) where email is not null and btrim(email)<>'' and is_deleted=false;
create table public.bookings(id uuid primary key default gen_random_uuid(),business_id uuid not null,customer_id uuid,job_id uuid,booking_number bigint generated always as identity,status text,event_start_time time,event_end_time time,rental_starts_at timestamptz,rental_ends_at timestamptz,delivery_address text,delivery_city text,delivery_state text,delivery_zip text,notes text,subtotal_cents bigint,tax_cents bigint default 0,total_cents bigint,agreement_accepted_at timestamptz,discount_cents bigint default 0,delivery_fee_cents bigint default 0,deposit_cents bigint,balance_due_cents bigint,payment_request_expires_at timestamptz,assisted_request_key uuid,assisted_pricing_snapshot jsonb,tax_snapshot jsonb,discount_snapshot jsonb,taxable_subtotal_cents bigint,delivery_distance_miles numeric,delivery_rule_snapshot jsonb,delivery_origin_snapshot jsonb,delivery_destination_snapshot jsonb,delivery_inside_service_area boolean,delivery_calculated_at timestamptz,delivery_provider text,delivery_provider_metadata jsonb);
create unique index bookings_assisted_request_key on public.bookings(business_id,assisted_request_key) where assisted_request_key is not null;
create table public.booking_items(id uuid primary key default gen_random_uuid(),booking_id uuid not null,inventory_item_id uuid not null,rental_date date,quantity integer,unit_price_cents integer,status text,rental_days integer,base_unit_price_cents integer,additional_day_unit_price_cents integer,rental_pricing_type text,standard_rental_hours integer,item_name_snapshot text,assisted_pricing_snapshot jsonb);
create table public.rental_listing_inventory_requirements(listing_inventory_item_id uuid not null,resource_inventory_item_id uuid not null,quantity_required integer not null);
create table public.blocked_dates(inventory_item_id uuid,blocked_date date);
create table public.booking_inventory_reservations(business_id uuid,booking_id uuid,booking_item_id uuid,listing_inventory_item_id uuid,resource_inventory_item_id uuid,quantity integer,revenue_allocation_weight numeric,rental_starts_at timestamptz,rental_ends_at timestamptz);
create table public.job_addon_catalog(id uuid primary key,business_id uuid not null,name text not null,description text,default_unit_price_cents integer not null,is_taxable boolean not null default false,is_active boolean not null default true,customer_visible boolean not null default true,visibility text not null default 'public_future',max_customer_quantity integer);
create table public.job_addons(id uuid primary key default gen_random_uuid(),business_id uuid,booking_id uuid,catalog_id uuid,origin text,name_snapshot text,description_snapshot text,quantity integer,unit_price_cents bigint,is_taxable boolean,tax_rate_basis_points integer,subtotal_cents bigint,tax_cents bigint,total_cents bigint);
create table public.booking_charge_lines(id uuid primary key default gen_random_uuid(),business_id uuid,booking_id uuid,job_addon_id uuid,line_type text,name_snapshot text,description_snapshot text,quantity integer,unit_price_cents bigint,subtotal_cents bigint,tax_cents bigint,total_cents bigint);
SQL
sql <"$root/bootstrap.sql"
sql -c 'alter table public.inventory_items rename column additional_day_flat_rate_cents to additional_day_flat_rate_cents_override'
# Load the exact production canonical reservation function, then both real V2
# migrations. The fixture above only supplies its pre-existing tables.
sed -n '168,244p' supabase/migrations/20260911000200_shared_rental_inventory.sql >"$root/canonical.sql"
sql <"$root/canonical.sql"
sql <supabase/migrations/20261202000100_assisted_rental_booking_v2.sql
sql <supabase/migrations/20261202000200_assisted_rental_booking_v2_tenant_guard.sql
sql <<'SQL'
insert into public.businesses values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.booking_settings(business_id) select id from public.businesses;
insert into public.inventory_items(id,business_id,name,daily_price_cents,stock_quantity) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Timed listing',10000,1),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Shared listing',12000,1),
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Other tenant listing',10000,1),
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Shared resource',0,1);
insert into public.rental_listing_inventory_requirements values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',1),
 ('10000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',1),
 ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',1);
insert into public.job_addon_catalog values('40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Generator','',5000,false,true,true,'public_future',2);
grant usage on schema public to service_role,authenticated,anon;
SQL
items='[{"inventoryItemId":"10000000-0000-0000-0000-000000000001","quantity":1}]'
quote(){ printf '%s' "{\"quoteFingerprint\":\"$1\",\"schedule\":{\"eventDate\":\"$2\",\"pickupDate\":\"$3\",\"eventStartTime\":\"09:00\",\"pickupTime\":\"17:00\"},\"customer\":{\"firstName\":\"Ada\",\"lastName\":\"Lovelace\",\"email\":\"ada@example.test\",\"phone\":\"5551234567\"},\"deliveryAddress\":{\"address\":\"1 Test Way\",\"city\":\"Mesa\",\"zip\":\"85201\"},\"subtotalCents\":10000,\"discountCents\":1000,\"deliveryFeeCents\":500,\"taxCents\":760,\"totalCents\":10260,\"depositCents\":3000$4}"; }
call_v2(){ q "set role service_role; select booking_id from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','$1','$items'::jsonb,'$(quote "$2" "$3" "$4" "$5" | tr -d '\\')'::jsonb)"; }

first="$(call_v2 '50000000-0000-0000-0000-000000000001' 'one' '2031-05-10' '2031-05-10' ',\"addons\":[{\"catalogId\":\"40000000-0000-0000-0000-000000000001\",\"quantity\":1,\"taxCents\":0}]')"
eq "$(q "select total_cents||':'||deposit_cents||':'||balance_due_cents from public.bookings where id='$first'")" '10260:3000:7260' 'atomic financial snapshot'
eq "$(q "set timezone='America/Phoenix'; select event_start_time||':'||event_end_time||':'||rental_starts_at::date||':'||rental_ends_at::date from public.bookings where id='$first'")" '09:00:00:17:00:00:2031-05-10:2031-05-10' 'event and pickup times'
eq "$(q "select count(*) from public.job_addons where booking_id='$first'")" 1 'eligible addon persisted'
replay="$(call_v2 '50000000-0000-0000-0000-000000000001' 'one' '2031-05-10' '2031-05-10' ',\"addons\":[{\"catalogId\":\"40000000-0000-0000-0000-000000000001\",\"quantity\":1,\"taxCents\":0}]')"; eq "$replay" "$first" 'idempotent replay'
expect_fail "select * from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','$items'::jsonb,'$(quote changed 2031-05-10 2031-05-10 '')'::jsonb)" 'quote fingerprint mismatch'
expect_fail "select * from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002','[{\"inventoryItemId\":\"20000000-0000-0000-0000-000000000001\",\"quantity\":1}]'::jsonb,'$(quote cross 2031-05-12 2031-05-12 '')'::jsonb)" 'cross tenant item'
expect_fail "select * from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000003','$items'::jsonb,'$(quote conflict 2031-05-10 2031-05-10 '')'::jsonb)" 'quantity conflict'
expect_fail "select * from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000004','[{\"inventoryItemId\":\"10000000-0000-0000-0000-000000000002\",\"quantity\":1}]'::jsonb,'$(quote shared 2031-05-10 2031-05-10 '')'::jsonb)" 'shared resource conflict'
multi="$(call_v2 '50000000-0000-0000-0000-000000000005' 'multi' '2031-05-14' '2031-05-16' '')"; eq "$(q "select rental_days from public.booking_items where booking_id='$multi'")" 3 'multi-day reservation'
before="$(q 'select count(*) from public.bookings')"
expect_fail "select * from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000006','$items'::jsonb,'$(quote rollback 2031-05-20 2031-05-20 ',"addons":[{"catalogId":"40000000-0000-0000-0000-000000000099","quantity":1}]')'::jsonb)" 'addon rollback'
eq "$(q 'select count(*) from public.bookings')" "$before" 'rollback after canonical insert'
eq "$(q 'select count(*) from public.booking_inventory_reservations')" 2 'failed transactions left no extra reservations'
eq "$(q "select count(*) from public.booking_charge_lines where booking_id='$first' and total_cents=5000")" 1 'add-on charge persisted exactly once'
eq "$(q "select count(*) from public.bookings where business_id='00000000-0000-0000-0000-000000000002'")" 0 'cross-tenant rejection left no booking'
expect_fail "set role authenticated; select * from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000007','$items'::jsonb,'$(quote denied 2031-05-21 2031-05-21 '')'::jsonb)" 'service-role only'
for n in 1 2; do sql -Atqc "select booking_id from public.create_assisted_rental_booking_v2('00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-00000000000$((7+n))','$items'::jsonb,'$(quote concurrent$n 2031-05-25 2031-05-25 '')'::jsonb)" >"$root/concurrent-$n" 2>&1 & done; wait || true
eq "$(q "select count(*) from public.bookings where (rental_starts_at at time zone 'America/Phoenix')::date='2031-05-25'")" 1 'concurrent inventory lock'
echo "Rental V2 PostgreSQL transaction harness passed using $backend (16 assertions)."
