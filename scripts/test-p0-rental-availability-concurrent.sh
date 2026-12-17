#!/usr/bin/env bash
# Uses only the disposable socket supplied by test-p0-rental-return.sh.
set -euo pipefail
pg_bin="${1:?PostgreSQL bin directory required}"
socket="${2:?Disposable socket directory required}"
[[ -S "$socket/.s.PGSQL.5432" ]] || exit 1
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
psql_local=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -d postgres)
"${psql_local[@]}" >/dev/null <<'SQL'
insert into public.inventory_items values ('00000000-0000-0000-0000-000000000052','00000000-0000-0000-0000-000000000001','Blower',1,true);
insert into public.bookings values
 ('00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000001',null,'confirmed',now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000043','00000000-0000-0000-0000-000000000001',null,'confirmed',now()+interval '1 day');
SQL
cat > "$socket/reserve-first.sql" <<'SQL'
begin;
set application_name='p0-reserve-first';
insert into public.booking_inventory_reservations values
 ('00000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000052','Blower',1,now()+interval '1 day',now()+interval '2 days');
select pg_sleep(4);
commit;
SQL
cat > "$socket/reserve-second.sql" <<'SQL'
insert into public.booking_inventory_reservations values
 ('00000000-0000-0000-0000-000000000073','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000043','00000000-0000-0000-0000-000000000052','Blower',1,now()+interval '1 day',now()+interval '2 days');
SQL
"${psql_local[@]}" -f "$socket/reserve-first.sql" > "$socket/reserve-first.log" 2>&1 &
first=$!
trap 'kill "$first" 2>/dev/null || true' EXIT
ready=0
for attempt in {1..80}; do
  if [[ "$("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where application_name='p0-reserve-first' and wait_event='PgSleep'")" == 1 ]]; then ready=1; break; fi
  kill -0 "$first" 2>/dev/null || break
  sleep 0.1
done
[[ "$ready" == 1 ]] || { cat "$socket/reserve-first.log"; exit 1; }
if "${psql_local[@]}" -f "$socket/reserve-second.sql" > "$socket/reserve-second.log" 2>&1; then
  echo 'Concurrent oversell accepted' >&2; exit 1
fi
grep -q 'Resource is already reserved' "$socket/reserve-second.log" || { cat "$socket/reserve-second.log"; exit 1; }
wait "$first" || { cat "$socket/reserve-first.log"; exit 1; }
trap - EXIT
count=$("${psql_local[@]}" -Atc "select count(*) from public.booking_inventory_reservations where resource_inventory_item_id='00000000-0000-0000-0000-000000000052'")
[[ "$count" == 1 ]] || exit 1
echo 'PASS: concurrent inventory allocation prevents overselling'
