#!/usr/bin/env bash
# Disposable local PostgreSQL only. Requires initdb, pg_ctl and psql on PATH.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
temp="$(mktemp -d /tmp/jira136.XXXXXX)"
mkdir "$temp/socket"
echo "Local test cluster: $temp"
initdb -D "$temp/data" -A trust --no-locale --encoding=UTF8 > "$temp/init.log"
pg_ctl -D "$temp/data" -l "$temp/server.log" -o "-k $temp/socket -h '' -p 55436" start
trap 'pg_ctl -D "$temp/data" stop -m fast' EXIT
psql_local() { psql -h "$temp/socket" -p 55436 -d postgres -v ON_ERROR_STOP=1 "$@"; }
cd "$root"
psql_local -f tests/fixtures/jira136-package-postgres.sql \
  -f supabase/migrations/20261223160431_package_preserving_rental_amendment.sql \
  -f tests/fixtures/jira136-package-assertions.sql
psql_local -f tests/fixtures/jira136-package-payment-race.sql
cat > "$temp/payment.sql" <<PAYMENT_SQL
begin;
select lock_booking_financial_operations(md5('business')::uuid,md5('racebooking')::uuid);
insert into payments(business_id,booking_id,job_id,status)
 values(md5('business')::uuid,md5('racebooking')::uuid,md5('racejob')::uuid,'processing');
\! touch "$temp/payment-locked"
select pg_sleep(2);
commit;
PAYMENT_SQL
psql_local -f "$temp/payment.sql" > "$temp/payment.log" 2>&1 & payment_pid=$!
for attempt in {1..100}; do
  [[ -f "$temp/payment-locked" ]] && break
  sleep 0.1
done
[[ -f "$temp/payment-locked" ]] || { echo "Payment lock was not acquired" >&2; exit 1; }
if psql_local -c "select commit_preserved_package_amendment(md5('business')::uuid,md5('racebooking')::uuid,
 md5('raceamendment')::uuid,md5('racerevision')::uuid);" > "$temp/amendment.log" 2>&1; then
  echo "Concurrent payment was not blocked" >&2
  exit 1
fi
wait "$payment_pid"
grep -q 'Payment reconciliation required' "$temp/amendment.log"
psql_local -c "update inventory_items set stock_quantity=21 where id=md5('chair')::uuid;
 insert into bookings(id,business_id,status,rental_starts_at,rental_ends_at)
 values (md5('race1')::uuid,md5('business')::uuid,'confirmed','2026-12-25 07:00Z','2026-12-26 06:59Z'),
        (md5('race2')::uuid,md5('business')::uuid,'confirmed','2026-12-25 07:00Z','2026-12-26 06:59Z');"
race_reservation() {
  local name="$1"
  psql_local -c "begin;
   select assert_rental_resource_available_except(md5('business')::uuid,md5('chair')::uuid,1,
    '2026-12-25 07:00Z','2026-12-26 06:59Z',0,md5('$name')::uuid);
   insert into booking_inventory_reservations(business_id,booking_id,resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at)
    values(md5('business')::uuid,md5('$name')::uuid,md5('chair')::uuid,1,'2026-12-25 07:00Z','2026-12-26 06:59Z');
   select pg_sleep(1); commit;" > "$temp/$name.log" 2>&1
}
set +e
race_reservation race1 & first=$!
race_reservation race2 & second=$!
wait "$first"; first_status=$?
wait "$second"; second_status=$?
set -e
if ! { [[ "$first_status" -eq 0 && "$second_status" -ne 0 ]] || [[ "$first_status" -ne 0 && "$second_status" -eq 0 ]]; }; then
  echo "Expected exactly one successful concurrent reservation." >&2
  exit 1
fi
grep -q 'Resource is already reserved' "$temp/race1.log" "$temp/race2.log"
psql_local -c "do \$\$ begin
 if (select count(*) from booking_inventory_reservations where booking_id in (md5('race1')::uuid,md5('race2')::uuid))<>1
 then raise exception 'Concurrent reservation oversold'; end if; end \$\$;"
echo "Jira #136 synthetic PostgreSQL tests passed."
