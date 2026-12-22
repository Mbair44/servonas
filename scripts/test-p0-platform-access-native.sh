#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PGPASSWORD:-}" == postgres ]] || { echo "Disposable CI Supabase only" >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql(){ psql -X -qAt -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
sql -f "$root/scripts/p0-platform-access-native.sql" >/dev/null
for i in $(seq 1 12); do
 (sql -c "set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000401'; select platform_manage_access('a0000000-0000-4000-8000-000000000303',0,'grant','concurrent grant','CONFIRM','growth');" >"$tmp/$i" 2>"$tmp/$i.err" || true) &
done
wait
[[ "$(grep -l '^1$' "$tmp"/[0-9]* | wc -l | tr -d ' ')" == 1 ]] || { cat "$tmp"/*; exit 1; }
for f in "$tmp"/*.err; do [[ ! -s "$f" ]] || grep -q 'Access changed; refresh' "$f" || { cat "$f"; exit 1; }; done
[[ "$(sql -c "select count(*) from platform_access_audit where business_id='a0000000-0000-4000-8000-000000000303'")" == 1 ]]
sql -c "set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000401'; select platform_manage_access('a0000000-0000-4000-8000-000000000304',0,'grant','race with billing','CONFIRM','scale')" >"$tmp/admin-race" &
admin_pid=$!
snapshot='{"subscription":"sub_access_race","customer":"cus_access_race","price":"price_access_growth","status":"active","session":"cs_access_race","paidVerified":true}'
sql -c "select reconcile_servonas_subscription('a0000000-0000-4000-8000-000000000304',0,'$snapshot'::jsonb)" >"$tmp/billing-race" &
billing_pid=$!
wait "$admin_pid"; wait "$billing_pid"
[[ "$(sql -c "select p0_effective_entitlement_plan('a0000000-0000-4000-8000-000000000304')='scale' and (select status='active' from business_platform_subscriptions where business_id='a0000000-0000-4000-8000-000000000304')")" == t ]]
echo "Native access assertions: $(sql -c 'select count(*) from p0_access_test.assertions'); 12 independent sessions: one grant, one audit."
