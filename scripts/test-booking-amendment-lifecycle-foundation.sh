#!/usr/bin/env bash
set -euo pipefail
root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-amendment-foundation.XXXXXX")"
data="$root/data"; socket="$root/socket"; port="${PGPORT:-55439}"
pg_bin_dir="${PG_BIN_DIR:-}"
if [[ -n "$pg_bin_dir" && -x "$pg_bin_dir/pg_ctl" ]]; then
  pg_ctl_bin="$pg_bin_dir/pg_ctl"; initdb_bin="$pg_bin_dir/initdb"; psql_bin="$pg_bin_dir/psql"
else
  pg_ctl_bin="$(command -v pg_ctl)"; initdb_bin="$(command -v initdb)"; psql_bin="$(command -v psql)"
fi
version="$($psql_bin --version)"
cleanup(){ "$pg_ctl_bin" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
echo "postgresql=$version"
echo "pg_bin_dir=${pg_bin_dir:-PATH}"
"$initdb_bin" -D "$data" -A trust --no-locale -U postgres >/dev/null
mkdir -p "$socket"
"$pg_ctl_bin" -D "$data" -o "-k $socket -p $port -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" -w start >/dev/null
sql(){ "$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres "$@"; }
sql <<'SQL'
create extension if not exists pgcrypto;
create role authenticated;
create table businesses(id uuid primary key);
create table bookings(id uuid primary key,business_id uuid not null references businesses(id));
create table inventory_items(id uuid primary key,business_id uuid not null references businesses(id));
create or replace function has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable as $$
 select p_business_id::text=current_setting('app.business_id',true)
   and current_setting('app.role',true)=any(p_roles)
$$;
create table booking_amendments(
 id uuid primary key default gen_random_uuid(), business_id uuid not null references businesses(id), booking_id uuid not null references bookings(id),
 amendment_type text not null check(amendment_type='add_items'), requested_items jsonb not null check(jsonb_typeof(requested_items)='array' and jsonb_array_length(requested_items)>0),
 pricing_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(pricing_snapshot)='object'), old_totals jsonb not null default '{}'::jsonb check(jsonb_typeof(old_totals)='object'), new_totals jsonb not null default '{}'::jsonb check(jsonb_typeof(new_totals)='object'),
 required_payment_cents integer not null default 0 check(required_payment_cents>=0), status text not null default 'pending_payment' check(status in ('pending_payment','payment_processing','applying','paid','applied','failed','cancelled','expired','application_failed')),
 idempotency_key text not null, created_at timestamptz not null default now(), expires_at timestamptz not null, unique(booking_id,idempotency_key)
);
insert into businesses values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into bookings values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000002');
SQL
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -f supabase/migrations/20261208000200_booking_amendment_lifecycle_foundation.sql >/dev/null
sql <<'SQL'
grant usage on schema public to authenticated;
grant select on booking_amendment_lifecycle_events to authenticated;
do $$ declare s text; begin
 foreach s in array array['pending_payment','payment_processing','applying','paid','applied','failed','cancelled','expired','application_failed'] loop
  execute format('insert into booking_amendments(business_id,booking_id,amendment_type,requested_items,idempotency_key,expires_at,status) values (%L,%L,''add_items'',%L,%L,now()+interval ''1 hour'',%L)', '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','[{"inventoryItemId":"i","quantity":1}]',s||'-key',s);
 end loop;
end $$;
insert into booking_amendments(business_id,booking_id,amendment_type,requested_items,idempotency_key,expires_at,status,pricing_mode,proposal_fingerprint,fingerprint_version)
 values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','proposal','[{}]','proposal-a',now()+interval '15 minutes','draft','new_date','same-content','proposal-v1'),
       ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','proposal','[{}]','proposal-b',now()+interval '15 minutes','cancelled','new_date','same-content','proposal-v1');
insert into booking_amendment_lifecycle_events(business_id,amendment_id,to_status,amendment_revision) select business_id,id,'draft',1 from booking_amendments where idempotency_key='proposal-a';
do $$ begin
 begin
  insert into booking_amendments(business_id,booking_id,amendment_type,requested_items,idempotency_key,expires_at,status) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','add_items','[{"inventoryItemId":"i","quantity":1}]','pending_payment-key',now()+interval '1 hour','pending_payment');
  raise exception 'duplicate idempotency key was accepted';
 exception when unique_violation then null;
 end;
 begin
  insert into booking_amendment_lifecycle_events(business_id,amendment_id,to_status,amendment_revision) select '00000000-0000-0000-0000-000000000002',id,'draft',1 from booking_amendments where idempotency_key='proposal-a';
  raise exception 'cross-tenant lifecycle event was accepted';
 exception when foreign_key_violation then null;
 end;
end $$;
alter table booking_amendment_lifecycle_events force row level security;
set role authenticated;
set app.business_id='00000000-0000-0000-0000-000000000001'; set app.role='owner';
do $$ begin if (select count(*) from booking_amendment_lifecycle_events)<>1 then raise exception 'owner could not read own tenant events'; end if; end $$;
set app.business_id='00000000-0000-0000-0000-000000000002'; set app.role='owner';
do $$ begin if (select count(*) from booking_amendment_lifecycle_events)<>0 then raise exception 'cross-tenant owner read succeeded'; end if; end $$;
set app.business_id='00000000-0000-0000-0000-000000000001'; set app.role='staff';
do $$ begin if (select count(*) from booking_amendment_lifecycle_events)<>0 then raise exception 'unauthorized staff read succeeded'; end if; end $$;
reset role;
do $$ begin
 if (select count(*) from booking_amendments where status='application_failed')<>1 then raise exception 'legacy application_failed status was not preserved'; end if;
 if (select count(*) from booking_amendments where proposal_fingerprint='same-content')<>2 then raise exception 'same content with distinct operation identities was rejected'; end if;
 if (select count(*) from booking_amendment_lifecycle_events)<>1 then raise exception 'lifecycle event was not persisted'; end if;
 if not exists(select 1 from pg_policies where tablename='booking_amendment_lifecycle_events' and policyname='staff view amendment lifecycle events') then raise exception 'lifecycle RLS policy missing'; end if;
end $$;
select 'booking amendment lifecycle foundation PostgreSQL checks passed' as result;
SQL
