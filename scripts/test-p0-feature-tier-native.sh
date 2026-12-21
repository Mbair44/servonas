#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ "${CI:-}" == true && "${PGPASSWORD:-}" == postgres ]] || { echo "Disposable CI Supabase only" >&2; exit 1; }
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql() { psql -X -qAt -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
sql -f "$root/scripts/p0-feature-tier-native.sql" >/dev/null
for i in $(seq 1 18); do
 (sql -c "select allowed from public.claim_manual_booking_allowance('a0000000-0000-4000-8000-000000000201','race-$i',null)" >"$tmp/$i" ) &
done
wait
[[ "$(grep -l '^t$' "$tmp"/* | wc -l | tr -d ' ')" == 10 ]] || { echo "Expected ten reservations"; exit 1; }
[[ "$(grep -l '^f$' "$tmp"/* | wc -l | tr -d ' ')" == 8 ]] || { echo "Expected eight denials"; exit 1; }
echo "Native assertions: $(sql -c 'select count(*) from p0_feature_test.assertions'); 18 independent sessions: 10 allowed, 8 denied."
