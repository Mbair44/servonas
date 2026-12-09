#!/usr/bin/env bash
set -euo pipefail

root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-9b-atomic.XXXXXX")"
data="$root/data"; socket="$root/socket"; port="${PGPORT:-55445}"
pg_bin_dir="${PG_BIN_DIR:-}"
if [[ -n "$pg_bin_dir" && -x "$pg_bin_dir/pg_ctl" ]]; then
  pg_ctl_bin="$pg_bin_dir/pg_ctl"; initdb_bin="$pg_bin_dir/initdb"; createdb_bin="$pg_bin_dir/createdb"; psql_bin="$pg_bin_dir/psql"
else
  pg_ctl_bin="$(command -v pg_ctl)"; initdb_bin="$(command -v initdb)"; createdb_bin="$(command -v createdb)"; psql_bin="$(command -v psql)"
fi
cleanup(){ "$pg_ctl_bin" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
"$initdb_bin" -D "$data" -A trust --no-locale -U postgres >/dev/null
mkdir -p "$socket"
"$pg_ctl_bin" -D "$data" -o "-k $socket -p $port -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" -w start >/dev/null
sql(){ "$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres "$@"; }

echo "postgresql=$($psql_bin --version)"

read -r -d '' base_schema <<'SQL' || true
create extension if not exists pgcrypto;
do $$begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end$$;
alter default privileges in schema public grant all on tables to anon, authenticated;
create table businesses(id uuid primary key);
create table bookings(id uuid primary key,business_id uuid not null references businesses(id));
create table booking_amendments(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  booking_id uuid not null references bookings(id),
  amendment_type text not null check(amendment_type='add_items'),
  requested_items jsonb not null check(jsonb_array_length(requested_items)>0),
  pricing_snapshot jsonb not null default '{}'::jsonb,
  old_totals jsonb not null default '{}'::jsonb,
  new_totals jsonb not null default '{}'::jsonb,
  required_payment_cents int not null default 0,
  status text not null check(status in ('pending_payment','payment_processing','applying','paid','applied','failed','cancelled','expired','application_failed')),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique(booking_id,idempotency_key)
);
create or replace function has_business_role(uuid,text[]) returns boolean language sql stable as $$select false$$;
insert into businesses values('00000000-0000-0000-0000-000000000001');
insert into bookings values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001');
insert into booking_amendments(business_id,booking_id,amendment_type,requested_items,status,idempotency_key,expires_at)
values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','add_items','[{"x":1}]','applied','legacy',now()+interval '1 hour');
SQL

sql postgres -v ON_ERROR_STOP=1 -c "$base_schema"
sql postgres -v ON_ERROR_STOP=1 -f scripts/phase2c_booking_amendment_lifecycle_atomic.sql >/dev/null
echo 'atomic_success=passed'

"$createdb_bin" -h "$socket" -p "$port" -U postgres rollbackdb
sql rollbackdb -v ON_ERROR_STOP=1 -c "$base_schema"
if { awk '/grant all privileges on table public\.booking_amendment_lifecycle_events to service_role;/{print; print "grant select on table public.booking_amendment_lifecycle_events to anon;"; next} {print}' scripts/phase2c_booking_amendment_lifecycle_atomic.sql | sed '$d'; echo 'select 1/0;'; echo 'commit;'; } | sql rollbackdb -v ON_ERROR_STOP=1 >/dev/null 2>&1; then
  echo 'rollback_inherited_anon_select=failed'; exit 1
fi
result="$(sql rollbackdb -At -c "select coalesce(to_regclass('public.booking_amendment_lifecycle_events')::text,'absent') || '|' || (select count(*) from information_schema.columns where table_schema='public' and table_name='booking_amendments' and column_name='amendment_revision')")"
[[ "$result" == 'absent|0' ]] || { echo "rollback_state=$result"; exit 1; }
echo 'rollback_inherited_anon_select=passed'
