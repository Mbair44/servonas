#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == /tmp/jira136-native.*/socket ]] || { echo "Disposable Jira 136 socket required" >&2; exit 1; }
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
psql -X -q -v ON_ERROR_STOP=1 -v race_setup=1 -f tests/fixtures/jira136-reauthorization.sql
business="(md5('jira136-reauth:business')::uuid)"
booking="(md5('jira136-reauth:booking')::uuid)"
actor="(md5('jira136-reauth:actor')::uuid)"
request="(select request_booking_payment_authorization($business,$booking,$actor,'race-request','cus_fixture','pm_fixture',repeat('a',64)))"
id="$(PGOPTIONS='-c request.jwt.claim.role=service_role' psql -X -Atq -v ON_ERROR_STOP=1 -c "select $request")"
cat > "$temp/checkout.sql" <<SQL
begin;
set local request.jwt.claim.role='service_role';
select claim_p0_booking_checkout($business,$booking,8691,'race-checkout');
\! touch "$temp/locked"
select pg_sleep(2);
commit;
SQL
psql -X -q -v ON_ERROR_STOP=1 -f "$temp/checkout.sql" > "$temp/checkout.log" 2>&1 &
pid=$!
for n in $(seq 1 100); do [[ -f "$temp/locked" ]] && break; sleep 0.1; done
[[ -f "$temp/locked" ]] || { wait "$pid"; exit 1; }
if PGOPTIONS='-c request.jwt.claim.role=service_role' psql -X -q -v ON_ERROR_STOP=1 \
 -c "select confirm_booking_payment_authorization($business,$booking,'$id','cus_fixture','pm_fixture','seti_race')" > "$temp/confirm.log" 2>&1; then
 echo "Concurrent checkout failed to block authorization" >&2; exit 1
fi
wait "$pid"
grep -q 'Authorization expired or booking changed' "$temp/confirm.log"
echo "Concurrent checkout blocks renewed authorization."
