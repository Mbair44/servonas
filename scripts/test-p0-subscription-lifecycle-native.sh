#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PGPASSWORD:-}" == postgres ]] || { echo "Disposable CI Supabase only" >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql(){ psql -X -qAt -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
sql -f "$root/scripts/p0-subscription-lifecycle-native.sql" >/dev/null
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for i in $(seq 1 8); do
 (sql -c "select public.reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000506',0,'{\"subscription\":\"sub_lifecycle_race\",\"customer\":\"cus_lifecycle_race\",\"price\":\"price_lifecycle_g\",\"status\":\"active\",\"session\":\"cs_lifecycle_race\",\"paidVerified\":true}')" >"$tmp/out$i" 2>"$tmp/err$i" || true) &
done
wait
[[ "$(grep -l '^reconciled$' "$tmp"/out* | wc -l | tr -d ' ')" == 1 ]] || { cat "$tmp"/*; exit 1; }
for f in "$tmp"/err*; do [[ ! -s "$f" ]] || grep -q 'Retry fresh Stripe snapshot' "$f" || { cat "$f"; exit 1; }; done
[[ "$(sql -c "select reconciliation_version=1 and plan_key='growth' from public.business_platform_subscriptions where business_id='a0000000-0000-4000-8000-000000000506'")" == t ]]
[[ "$(sql -c "select count(*) from public.business_entitlements where business_id='a0000000-0000-4000-8000-000000000506' and status='active'")" == 1 ]]
echo "Native cumulative assertions: $(sql -c 'select count(*) from p0_access_test.assertions'); 8 independent lifecycle sessions: one reconciliation."
