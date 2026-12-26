#!/usr/bin/env bash
set -euo pipefail
# Always create a new local cluster. No external database URL is accepted.
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d "/private/tmp/jira127-test.XXXXXXXX")
bin=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
cleanup() {
  "$bin/pg_ctl" -D "$tmp/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
mkdir "$tmp/socket"
env -i LC_ALL=C PATH="$bin:/usr/bin:/bin" HOME="$tmp" "$bin/initdb" -D "$tmp/data" -A trust --no-locale >/dev/null
env -i LC_ALL=C PATH="$bin:/usr/bin:/bin" HOME="$tmp" "$bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-k $tmp/socket -p 55437 -c listen_addresses=''" start >/dev/null || { cat "$tmp/server.log" >&2; exit 1; }
user=$(id -un)
for file in tests/fixtures/jira127-phase2/schema.sql \
  supabase/migrations/20261210001000_ticket39_shared_financial_lock.sql \
  supabase/migrations/20261226000100_jira127_authorization_candidate.sql \
  tests/fixtures/jira127-phase2/authorization.sql tests/fixtures/jira127-phase2/payment-states.sql \
  tests/fixtures/jira127-phase2/amendment-boundary.sql tests/fixtures/jira127-phase2/operational-indicators.sql tests/fixtures/jira127-phase2/collection-runtime.sql; do
  env -i LC_ALL=C PATH="$bin:/usr/bin:/bin" HOME="$tmp" "$bin/psql" -h "$tmp/socket" -p 55437 -U "$user" -d postgres -v ON_ERROR_STOP=1 -f "$root/$file" >/dev/null
  echo "PASS $file"
done

# Two independent sessions exercise the employee row lock and audit ordering.
local_psql() {
  env -i LC_ALL=C PATH="$bin:/usr/bin:/bin" HOME="$tmp" "$bin/psql" -h "$tmp/socket" -p 55437 -U "$user" -d postgres -v ON_ERROR_STOP=1 "$@"
}
local_psql -f "$root/tests/fixtures/jira127-phase2/concurrency-setup.sql" >/dev/null
local_psql >"$tmp/grant.log" <<'SQL' &
begin;
set local role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
select public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',true);
select pg_sleep(1);
commit;
SQL
grant_pid=$!
sleep 0.3
local_psql >/dev/null <<'SQL'
begin;
set local role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
select public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',false);
commit;
SQL
wait "$grant_pid"
local_psql -f "$root/tests/fixtures/jira127-phase2/concurrency-check.sql" >/dev/null
echo "PASS concurrent grant/revoke serialization"

# The same lock used by #39/#136 must serialize competing financial operations.
local_psql >/dev/null <<'SQL'
select set_config('test.role','service_role',false);
insert into public.bookings(id,business_id,total_cents,balance_due_cents)
 values ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001',1000,1000);
SQL
local_psql >"$tmp/lock.log" <<'SQL' &
begin;
select set_config('test.role','service_role',true);
select public.lock_booking_financial_operations('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031');
select pg_sleep(2);
commit;
SQL
lock_pid=$!
sleep 0.5
if local_psql >"$tmp/contender.log" 2>&1 <<'SQL'
begin;
select set_config('test.role','service_role',true);
set local lock_timeout='300ms';
select public.lock_booking_financial_operations('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031');
commit;
SQL
then
 echo "Competing lock unexpectedly succeeded" >&2
 wait "$lock_pid"
 exit 1
fi
wait "$lock_pid"
grep -q 'lock timeout' "$tmp/contender.log"
echo "PASS shared financial lock contention"
