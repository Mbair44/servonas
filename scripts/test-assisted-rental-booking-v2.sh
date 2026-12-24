#!/usr/bin/env bash
set -euo pipefail

# This is intentionally independent from the pricing harness. It creates a
# local cluster, fixture schema, and database, then removes all of them.
mode="${RENTAL_V2_DB_MODE:-native}"
root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-rental-v2.XXXXXX")"
data="$root/data"; socket="$root/socket"; backend=""; port=""
cleanup(){ [[ "$backend" == native ]] && "$pgctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
for prefix in "${PG_BIN_DIR:-}" "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do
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
    'addon rollback'|'add-on quantity limit') expected='selected add-ons are unavailable' ;;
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
sql <<'SQL'
create function public.has_business_role(uuid,text[]) returns boolean language sql as $$select false$$;
create function public.is_servonas_platform_admin() returns boolean language sql as $$select false$$;
create table auth.users(id uuid primary key);
create table public.business_entitlements(entitlement_key text);
create table public.business_platform_subscriptions(id uuid primary key);
create table public.booking_change_audit(booking_id uuid,business_id uuid,change_source text,change_type text,new_values jsonb,resulting_total_cents integer,resulting_balance_due_cents integer);
create table public.job_addon_audit_events(business_id uuid,booking_id uuid,addon_id uuid,action text,before_values jsonb,after_values jsonb);
create table public.booking_amendments(id uuid primary key,business_id uuid,booking_id uuid,status text,expires_at timestamptz,requested_items jsonb,pricing_snapshot jsonb,old_totals jsonb,new_totals jsonb);
SQL
sql <supabase/migrations/20260921000100_add_rental_items_to_existing_booking.sql
sql <supabase/migrations/20260928000200_rental_date_pricing.sql
sql <supabase/migrations/20260929000100_assisted_multi_item_booking.sql
sql <supabase/migrations/20261106000300_assisted_booking_catalog_addons.sql
sql <supabase/migrations/20261122000100_three_tier_pricing_phase_b.sql
sql <supabase/migrations/20261202000100_assisted_rental_booking_v2.sql
sql <supabase/migrations/20261202000200_assisted_rental_booking_v2_tenant_guard.sql
sql <supabase/migrations/20261202000300_manual_booking_allowance_retry.sql
sql -qc 'alter table public.job_addon_catalog add column inventory_item_id uuid references public.inventory_items(id)'
sql <supabase/migrations/20261202000400_assisted_rental_v2_stock_addon_guard.sql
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
legacy="$(q "set role service_role; select booking_id from public.create_assisted_rental_booking(
 '00000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000010',
 '[{\"inventoryItemId\":\"10000000-0000-0000-0000-000000000001\",\"quantity\":1,\"unitPriceCents\":11000}]',
 '{\"rentalDate\":\"2031-06-01\",\"firstName\":\"Ada\",\"lastName\":\"Lovelace\",\"email\":\"ada@example.test\",\"phone\":\"5551234567\",\"address\":\"1 Test Way\",\"city\":\"Mesa\",\"zip\":\"85201\",\"discount\":0,\"delivery\":0,\"tax\":0,\"deposit\":1000}')")"
eq "$(q "select total_cents||':'||deposit_cents||':'||(assisted_pricing_snapshot->>'source') from bookings where id='$legacy'")" '11000:1000:staff' 'legacy persisted financial snapshot'
eq "$(q "select date_pricing_snapshot->>'version' from booking_items where booking_id='$legacy'")" 1 'canonical date pricing snapshot'
expect_fail "set role anon; select * from public.create_assisted_rental_booking_v2(null,null,null,null)" 'service-role only'
expect_fail "set role authenticated; select * from public.create_assisted_rental_booking(null,null,null,null)" 'service-role only'
tenant='00000000-0000-0000-0000-000000000001'
sql -qc "insert into business_pricing_profiles(business_id,plan_key,billing_anchor_at,rollout_enabled) values('$tenant','starter',now(),true)"
for n in 1 2; do
  (
    key="50000000-0000-0000-0000-00000000002$n"
    usage="$(q "set role service_role; select usage_id from claim_manual_booking_allowance('$tenant','$key',null) where allowed")"
    [[ -n "$usage" ]] || exit 1
    if result="$(call_v2 "$key" "metered$n" 2031-06-10 2031-06-10 '' 2>&1)"; then
      eq "$(q "set role service_role; select finalize_manual_booking_allowance('$usage','$result',false)")" t 'consume winning allowance'
    else
      [[ "$result" == *'already reserved'* ]] || { printf '%s\n' "$result" >&2; exit 1; }
      eq "$(q "set role service_role; select finalize_manual_booking_allowance('$usage',null,true)")" t 'release losing allowance'
    fi
  ) &
  workers[$n]=$!
done
wait "${workers[1]}"
wait "${workers[2]}"
eq "$(q "select string_agg(state,',' order by state) from manual_booking_usage_ledger")" 'consumed,released' 'one allowance consumed and one released'
eq "$(q "select count(*) from manual_booking_usage_ledger l join bookings b on b.id=l.booking_id and b.business_id=l.business_id where l.state='consumed' and b.assisted_request_key::text=l.request_key")" 1 'consumed allowance linked to winning booking'
winner="$(q "select request_key from manual_booking_usage_ledger where state='consumed'")"
winner_id="$(q "select booking_id from manual_booking_usage_ledger where state='consumed'")"
eq "$(call_v2 "$winner" "metered${winner: -1}" 2031-06-10 2031-06-10 '')" "$winner_id" 'metered booking replay'
eq "$(q "select count(*) from manual_booking_usage_ledger where state='consumed'")" 1 'replay leaves one consumed allowance'
window_quote="$(quote windows 2031-06-14 2031-06-15 '')"
window_booking="$(q "set role service_role; select booking_id from create_assisted_rental_booking_v2('$tenant','50000000-0000-0000-0000-000000000030','$items',jsonb_set('$window_quote','{schedule,deliveryDate}','\"2031-06-14\"') || jsonb_build_object('schedule',('$window_quote'::jsonb->'schedule') || '{\"deliveryDate\":\"2031-06-14\",\"deliveryTime\":\"08:15\"}'::jsonb))")"
eq "$(q "select concat_ws(':',assisted_pricing_snapshot#>>'{schedule,deliveryDate}',assisted_pricing_snapshot#>>'{schedule,deliveryTime}',assisted_pricing_snapshot#>>'{schedule,pickupDate}',assisted_pricing_snapshot#>>'{schedule,pickupTime}') from bookings where id='$window_booking'")" '2031-06-14:08:15:2031-06-15:17:00' 'explicit delivery and pickup snapshot'
expect_fail "set role service_role; select * from create_assisted_rental_booking_v2('$tenant','50000000-0000-0000-0000-000000000031','$items','$(quote limit 2031-06-20 2031-06-20 ',"addons":[{"catalogId":"40000000-0000-0000-0000-000000000001","quantity":3}]')')" 'add-on quantity limit'
loser="$(q "select request_key from manual_booking_usage_ledger where state='released'")"
loser_usage="$(q "select id from manual_booking_usage_ledger where state='released'")"
for n in $(seq 1 9); do
  q "set role service_role; select usage_id from claim_manual_booking_allowance('$tenant','filler-$n',null) where allowed" >/dev/null
done
claim_retry="set role service_role; select allowed||':'||reason from claim_manual_booking_allowance('$tenant','$loser',null)"
eq "$(q "$claim_retry")" 'false:limit_reached' 'released key cannot bypass a full cycle'
eq "$(q "set role service_role; select finalize_manual_booking_allowance('$(
  q "select id from manual_booking_usage_ledger where request_key='filler-1'"
)',null,true)")" t 'free one allowance slot'
q "$claim_retry" >"$root/retry-1" & retry_one=$!
q "$claim_retry" >"$root/retry-2" & retry_two=$!
wait "$retry_one"
wait "$retry_two"
eq "$(sort "$root/retry-1" "$root/retry-2")" "$(printf 'true:idempotent\ntrue:reserved')" 'concurrent retries share one allowance slot'
eq "$(q "select id from manual_booking_usage_ledger where request_key='$loser' and state='reserved'")" "$loser_usage" 'retry reuses the released ledger row'
eq "$(q "select count(*) from manual_booking_usage_ledger where state in ('reserved','consumed')")" 10 'retry respects total plan capacity'

sql -qc "update job_addon_catalog set inventory_item_id='30000000-0000-0000-0000-000000000001'"
stock_quote="$(quote stock 2031-06-22 2031-06-22 ',"addons":[{"catalogId":"40000000-0000-0000-0000-000000000001","quantity":1}]')"
stock_counts="select (select count(*) from bookings)||':'||(select count(*) from booking_items)||':'||(select count(*) from booking_inventory_reservations)||':'||(select count(*) from job_addons)||':'||(select count(*) from booking_charge_lines)"
before_stock="$(q "$stock_counts")"
for n in 1 2; do
  expect_fail "set role service_role; select * from create_assisted_rental_booking_v2('$tenant','50000000-0000-0000-0000-00000000004$n','$items','$stock_quote')" 'addon rollback' &
  stock_workers[$n]=$!
done
wait "${stock_workers[1]}"
wait "${stock_workers[2]}"
eq "$(q "$stock_counts")" "$before_stock" 'stock-backed add-on rejection leaves no partial records'
sql -qc 'create table public.jobs(id uuid primary key default gen_random_uuid(),business_id uuid not null references businesses(id))'
sed -n '1,/^$/p' supabase/migrations/20260723000300_epic_5_checkpoint_3_job_idempotency.sql | sql
finance_before="$(q "select assisted_pricing_snapshot::text from bookings where id='$winner_id'")"
job="$(q "insert into jobs(business_id,request_key) values('$tenant','$winner_id') returning id")"
# Simulate a committed insert with a failed link, then recover the existing job.
if duplicate="$(q "insert into jobs(business_id,request_key) values('$tenant','$winner_id')" 2>&1)" ||
  [[ "$duplicate" != *jobs_business_request_key_unique* ]]; then
  printf 'Unexpected duplicate job result: %s\n' "$duplicate" >&2
  exit 1
fi
sql -qc "update bookings set job_id=(select id from jobs where business_id='$tenant' and request_key='$winner_id') where id='$winner_id' and job_id is null"
eq "$(q "select job_id from bookings where id='$winner_id'")" "$job" 'retry links the original persisted job'
eq "$(q "select assisted_pricing_snapshot::text from bookings where id='$winner_id'")" "$finance_before" 'job recovery preserves financial snapshot'
sql -qc 'alter table public.booking_items add column tax_snapshot jsonb'
sql -f supabase/migrations/20261118000200_fix_zero_total_assisted_bookings.sql
sql -f supabase/migrations/20261203000600_authoritative_assisted_rental_tax.sql
source tests/fixtures/authoritativeAssistedRentalTax.sh
echo "Rental V2 PostgreSQL transaction harness passed using $backend (38 assertions)."
if [[ "${TEST_RENTAL_RECOVERY:-}" == 1 ]]; then
 sql -qc 'create function public.is_business_member(uuid) returns boolean language sql stable as $$select false$$'
 sql -f supabase/migrations/20261016000100_rental_bundles.sql
 legacy_package="$(q "insert into rental_bundles(business_id,name,slug,status,weekday_price_cents,weekend_price_cents) values('$tenant','Legacy','legacy','published',4500,4500) returning id")"
 sql -f supabase/migrations/20261202000600_rental_bundle_inventory_admin.sql
 eq "$(q "select concat_ws(':',status,customer_visible,checkout_upsell_eligible,display_order,image_url is null) from rental_bundles where id='$legacy_package'")" 'published:t:f:0:t' 'legacy published package defaults'
 eq "$(q "update rental_bundles set display_order=7,image_url='https://example.test/test-image.webp' where id='$legacy_package' returning display_order || ':' || image_url")" '7:https://example.test/test-image.webp' 'presentation persistence'
 if [[ "${TEST_RENTAL_PACKAGE_TRANSACTIONS:-}" == 1 ]]; then
  sql -qc 'grant insert,update,delete,truncate on rental_bundles,rental_bundle_groups,rental_bundle_group_items,rental_bundle_addons to authenticated'
  sql -f supabase/migrations/20261202000800_transactional_rental_package_admin.sql
  source tests/fixtures/rentalPackageTransactions.sh
 fi
 if [[ "${TEST_MIXED_PACKAGE_RESERVATION:-}" == 1 ]]; then
  sed -n '23,54p' supabase/migrations/20260921000200_staged_booking_item_amendments.sql | sql
  sql -f supabase/migrations/20261203000100_mixed_package_reservation.sql
  source tests/fixtures/mixedPackageReservation.sh
  if [[ "${TEST_MIXED_CHECKOUT_PAYMENT:-}" == 1 ]]; then
   sql -f supabase/migrations/20261203000250_mixed_checkout_payment_state.sql
   # Exercise the production contract upgrade from the old allocation check.
   sql -f supabase/migrations/20261224161124_reconcile_mixed_checkout_deposit_allocation.sql
   # Reapplying to an already-correct contract must be safe.
   sql -f supabase/migrations/20261224161124_reconcile_mixed_checkout_deposit_allocation.sql
   source tests/fixtures/mixedCheckoutPayment.sh
   if [[ "${TEST_MIXED_SHARED_LISTINGS:-}" == 1 ]]; then
    sql -f supabase/migrations/20261203000300_mixed_shared_listing_allocation.sql
    source tests/fixtures/mixedSharedListings.sh
    if [[ "${TEST_CHRISTMAS_EXTENSIONS:-}" == 1 ]]; then
     sql -f supabase/migrations/20261204001000_christmas_rental_extensions.sql
     sql -f tests/fixtures/christmasRentalExtensions.sql
     if [[ "${TEST_CHRISTMAS_FIXED_PRICING:-}" == 1 ]]; then
      sql -f supabase/migrations/20261214190000_christmas_fixed_day_pricing.sql
      sql -f tests/fixtures/christmasFixedDayPricing.sql
     fi
    fi
    if [[ "${TEST_MIXED_BOOKING_DOCUMENTS:-}" == 1 ]]; then
     source tests/fixtures/mixedBookingDocuments.sh
     if [[ "${TEST_MIXED_CHECKOUT_FINALIZATION:-}" == 1 ]]; then
      source tests/fixtures/mixedCheckoutFinalization.sh
      if [[ "${TEST_RENTAL_MANIFEST:-}" == 1 ]]; then
       source tests/fixtures/rentalEquipmentManifest.sh
       if [[ "${TEST_RENTAL_PERFORMANCE:-}" == 1 ]]; then
        source tests/fixtures/rentalPerformanceReporting.sh
       fi
      fi
     fi
    fi
   fi
  fi
 fi
 sql -qc 'create database rental_recovery_harness'
 PSQL=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -d rental_recovery_harness)
 sql -f tests/fixtures/rentalRecovery.sql
 echo "Rental recovery PostgreSQL fixture passed."
fi
