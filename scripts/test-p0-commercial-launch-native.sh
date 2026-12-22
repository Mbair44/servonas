#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PGPASSWORD:-}" == postgres ]] || { echo "Disposable CI Supabase only" >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql(){ psql -X -qAt -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
sql -f "$root/scripts/p0-commercial-launch-native.sql" >/dev/null
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for i in $(seq 1 24); do
 (sql -c "select fee_cents from public.reserve_platform_fee('a0000000-0000-4000-8000-000000000603',(select cycle_starts_at from public.pricing_billing_cycle_bounds((select billing_anchor_at from public.business_pricing_profiles where business_id='a0000000-0000-4000-8000-000000000603'),now())),(select cycle_ends_at from public.pricing_billing_cycle_bounds((select billing_anchor_at from public.business_pricing_profiles where business_id='a0000000-0000-4000-8000-000000000603'),now())),'race-$i',20000,now()+interval '1 hour')" >"$tmp/$i" ) &
done
wait
[[ "$(sql -c "select sum(reserved_fee_cents) from public.platform_fee_reservations where business_id='a0000000-0000-4000-8000-000000000603'")" == 9900 ]]
[[ "$(sql -c "select count(*) from public.platform_fee_reservations where business_id='a0000000-0000-4000-8000-000000000603'")" == 24 ]]
echo "Native cumulative assertions: $(sql -c 'select count(*) from p0_access_test.assertions'); 24 independent fee reservations capped at 9900 cents."
