#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
pgbin="${PG_BIN:-$(pg_config --bindir)}"
root=$(mktemp -d /tmp/jira171-pg.XXXXXX)
cleanup() {
 "$pgbin/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true
 rm -rf "$root"
}
trap cleanup EXIT
"$pgbin/initdb" -D "$root/data" -A trust -U postgres >/dev/null
"$pgbin/pg_ctl" -D "$root/data" -l "$root/server.log" -o "-k $root -c listen_addresses=''" -w start >/dev/null
psql=("$pgbin/psql" -X -v ON_ERROR_STOP=1 -h "$root" -U postgres -d postgres)
"${psql[@]}" -q -f scripts/jira171_fixture.sql
"${psql[@]}" -q -f supabase/migrations/20261217000100_jira171_booking_confirmation_events.sql
"${psql[@]}" -q -f scripts/jira171_behavioral.sql
"${psql[@]}" -q -c "select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000004','{}')" >/dev/null &
first=$!
"${psql[@]}" -q -c "select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000004','{}')" >/dev/null &
second=$!
wait "$first"
wait "$second"
"${psql[@]}" -q -c "do \$\$ begin if (select count(*) from booking_confirmation_events where booking_id='40000000-0000-0000-0000-000000000004')<>1 then raise exception 'concurrency failed'; end if; raise notice 'PASS: concurrent confirmation unique'; end; \$\$"
