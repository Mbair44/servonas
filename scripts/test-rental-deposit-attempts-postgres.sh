#!/usr/bin/env bash
set -euo pipefail
pg="${PG_BIN:-/opt/homebrew/opt/postgresql@16/bin}"
[[ -x "$pg/initdb" ]] || { echo "Set PG_BIN to PostgreSQL 16 bin directory"; exit 2; }
root="$(mktemp -d "${TMPDIR:-/tmp}/rental-deposit-test.XXXXXX")"
cleanup(){ "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
mkdir "$root/socket"
"$pg/initdb" -D "$root/data" --no-locale --auth=trust >/dev/null
"$pg/pg_ctl" -D "$root/data" -l "$root/log" -o "-c listen_addresses='' -k '$root/socket'" -w start >/dev/null
psql=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$root/socket" -d postgres)
sql(){ "${psql[@]}" "$@"; }
sql >/dev/null <<'SQL'
create role anon; create role authenticated; create role service_role;
create table businesses(id uuid primary key);
create table bookings(id uuid primary key,business_id uuid,status text,deposit_cents bigint,amount_paid_cents bigint,balance_due_cents bigint default 5000,job_id uuid,payment_reconciliation_status text,stripe_checkout_session_id text,payment_request_expires_at timestamptz,payment_request_never_expires boolean default false);
create table booking_manage_tokens(booking_id uuid,revoked_at timestamptz,source text not null default 'system');
create unique index booking_manage_tokens_one_active on booking_manage_tokens(booking_id) where revoked_at is null;
create schema auth;
create function auth.role() returns text language sql as $$select 'service_role'::text$$;
create table p0_booking_checkout_claims(id uuid primary key default gen_random_uuid(),business_id uuid,booking_id uuid,amount_cents bigint,request_key text,session_id text,status text default 'active',updated_at timestamptz default now());
create unique index one_p0_claim on p0_booking_checkout_claims(business_id,booking_id) where status='active';
create table payments(business_id uuid,booking_id uuid,job_id uuid,status text);
create function lock_booking_financial_operations(uuid,uuid) returns void language sql as $$select pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text,0))$$;
create table platform_fee_reservations(id uuid primary key,business_id uuid);
create function release_platform_fee_reservation(uuid,text,text) returns boolean language sql as $$select true$$;
insert into businesses values('00000000-0000-0000-0000-000000000001');
insert into bookings(id,business_id,status,deposit_cents,amount_paid_cents) values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','pending_payment',15000,0);
SQL
sed -n '15,35p' supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql | sql >/dev/null
sql -f supabase/migrations/20261220175833_rental_deposit_checkout_attempts.sql >/dev/null
claim="select id from claim_rental_deposit_attempt('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','acct_test',15000)"
pids=()
for n in 1 2 3 4 5 6; do sql -Atqc "$claim" >"$root/claim$n" & pids+=("$!"); done
for pid in "${pids[@]}"; do wait "$pid"; done
[[ "$(sort -u "$root"/claim* | wc -l | tr -d ' ')" == 1 ]]
sql >/dev/null <<'SQL'
do $$
declare a uuid; b uuid:='00000000-0000-0000-0000-000000000001'; k uuid:='00000000-0000-0000-0000-000000000002';
begin
 select id into strict a from rental_deposit_checkout_attempts;
 if finish_rental_deposit_attempt(b,k,a,'cs_1',null,true,true) is not true then raise exception 'finish failed'; end if;
 if retire_rental_deposit_attempt(b,k,a,'cs_other',null) then raise exception 'wrong session retired'; end if;
 if not retire_rental_deposit_attempt(b,k,a,'cs_1',null) then raise exception 'retire failed'; end if;
 select id into strict a from claim_rental_deposit_attempt(b,k,'acct_test',15000);
 update bookings set amount_paid_cents=15000 where id=k;
 if finish_rental_deposit_attempt(b,k,a,'cs_2',null,true,true) then raise exception 'paid booking accepted'; end if;
 if has_function_privilege('authenticated','claim_rental_deposit_attempt(uuid,uuid,text,bigint)','execute') then raise exception 'public RPC exposed'; end if;
end $$;
SQL
sql >/dev/null <<'SQL'
insert into bookings(id,business_id,status,deposit_cents,amount_paid_cents,stripe_checkout_session_id)
values('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','pending_payment',15000,0,'cs_legacy');
select claim_p0_booking_checkout('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',15000,'legacy');
update p0_booking_checkout_claims set session_id='cs_legacy' where request_key='legacy';
select claim_rental_deposit_attempt('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','acct_test',15000);
update bookings set payment_reconciliation_status='reconciliation_required' where stripe_checkout_session_id='cs_legacy';
do $$
declare b uuid:='00000000-0000-0000-0000-000000000001'; k uuid:='00000000-0000-0000-0000-000000000003'; a uuid;
begin
 select id into strict a from rental_deposit_checkout_attempts where booking_id=k;
 begin perform claim_rental_deposit_attempt(b,k,'acct_test',15000); raise exception 'guard bypass'; exception when sqlstate '55000' then null; end;
 if finish_rental_deposit_attempt(b,k,a,'cs_legacy',null,true,true) then raise exception 'reconciliation finalized'; end if;
 if not exists(select 1 from rental_deposit_session_revocations where booking_id=k and session_id='cs_legacy') then raise exception 'legacy not queued'; end if;
end $$;
insert into bookings(id,business_id,status,deposit_cents,amount_paid_cents)
values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','pending_payment',15000,0);
select claim_rental_deposit_attempt('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','acct_test',15000);
update bookings set payment_reconciliation_status='reconciliation_required' where id='00000000-0000-0000-0000-000000000004';
do $$
declare b uuid:='00000000-0000-0000-0000-000000000001'; k uuid:='00000000-0000-0000-0000-000000000004'; a uuid;
begin
 select id into strict a from rental_deposit_checkout_attempts where booking_id=k;
 if finish_rental_deposit_attempt(b,k,a,'cs_race',null,true,true) then raise exception 'race finalized'; end if;
 if not exists(select 1 from rental_deposit_session_revocations where booking_id=k and session_id='cs_race') then raise exception 'race not queued'; end if;
end $$;
SQL
# Concurrent workers lease distinct revocations.
sql >/dev/null <<'SQL'
insert into rental_deposit_session_revocations(business_id,booking_id,session_id)
select '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','cs_due_'||n from generate_series(1,6) n;
SQL
pids=()
for n in 1 2 3 4 5 6 7; do
 sql -Atqc "select session_id from claim_rental_deposit_revocations('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004',1)" >"$root/lease$n" &
 pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
[[ "$(cat "$root"/lease* | sort -u | wc -l | tr -d ' ')" == 7 ]]
[[ "$(cat "$root"/lease* | wc -l | tr -d ' ')" == 7 ]]
# Run the actual fee reservation and capture functions in a separate database.
sql -c 'create database fee_test' >/dev/null
fee_sql(){ "${psql[@]}" -d fee_test "$@"; }
fee_sql -f scripts/fixtures/rental-deposit-fee-setup.sql >/dev/null
sed -n '/^create or replace function public.reserve_platform_fee/,/^end \$\$;/p' supabase/migrations/20261122000100_three_tier_pricing_phase_b.sql | fee_sql >/dev/null
sed -n '/^create or replace function public.finalize_platform_fee_reservation(/,/^end \$\$;/p' supabase/migrations/20261123000100_platform_fee_application_fee_identity.sql | fee_sql >/dev/null
fee_sql -f scripts/fixtures/rental-deposit-fee-assert.sql >/dev/null
pids=()
for n in 1 2 3 4 5 6; do
 fee_sql -Atqc "select fee_cents from reserve_platform_fee('00000000-0000-0000-0000-000000000001','2026-12-01','2027-01-01','parallel-$n',1000000,now()+interval '1 hour')" >"$root/fee$n" & pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
fee_sql -Atqc "select case when reserved_cents=9450 and captured_cents=450 and cap_cents=9900 then 1 else 0 end from platform_fee_cycles" | grep -qx 1
echo 'PASS: concurrent claims, finish, retirement, paid protection, RPC permissions'
