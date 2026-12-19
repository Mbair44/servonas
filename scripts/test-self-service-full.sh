#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true ]] || { echo 'Disposable CI only' >&2; exit 1; }
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS DATABASE_URL
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export PGPASSWORD=postgres
sql() { psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
q() { sql -qAtc "$1"; }
sql -f "$root/scripts/self-service-native-setup.sql"
actor=b0000000-0000-4000-8000-000000000011
for i in $(seq 1 12); do
 (q "set request.jwt.claim.sub='$actor'; set role authenticated; select public.provision_customer_onboarding('Native Launch','new','starter-acceptance-1219');" >"$tmp/p$i") &
done
wait
[[ "$(cat "$tmp"/p* | grep -E '^[a-f0-9-]{36}$' | sort -u | wc -l | tr -d ' ')" == 1 ]]
business="$(q "select id from public.businesses where slug='starter-acceptance-1219'")"
[[ -n "$business" ]]
for i in $(seq 1 18); do
 (q "select allowed from public.claim_manual_booking_allowance('$business','manual-$i','$actor')" >"$tmp/m$i") &
done
wait
[[ "$(grep -l '^t$' "$tmp"/m* | wc -l | tr -d ' ')" == 10 ]]
sql -v business="$business" -f "$root/scripts/self-service-native-verify.sql"
# Exercise the separately authorized repair in the disposable database only.
sql -f "$root/scripts/self-service-repair-fixture.sql"
sed 's/^rollback;$/commit;/' "$root/scripts/prepare-starter-acceptance-remediation.sql" > "$tmp/repair.sql"
repair_business="$(q "select id from public.businesses where slug='starteracceptance1219'")"
[[ -n "$repair_business" ]]
for attempt in 1 2; do
 sql -v business_id="$repair_business" -v owner_email=launch-remediate@example.invalid \
  -v operator=ci -v reason=disposable-validation -f "$tmp/repair.sql"
done
sql -f "$root/scripts/self-service-repair-verify.sql"
echo 'Native independent sessions: 12 provisioning requests, 18 allowance requests; repair replay checked.'
