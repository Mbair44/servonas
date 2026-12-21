#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PGPASSWORD:-}" == postgres ]] || { echo "Disposable CI Supabase only" >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql() { psql -X -qAt -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
sql -f "$root/scripts/stripe-integrity-native.sql" >/dev/null
a=a0000000-0000-4000-8000-000000000101
b=a0000000-0000-4000-8000-000000000102
snapshot_a='{"subscription":"sub_native_a","customer":"cus_native_a","price":"price_native_g","status":"active","session":"cs_native_a","paidVerified":true}'
snapshot_b='{"subscription":"sub_native_b","customer":"cus_native_b","price":"price_native_s","status":"active","session":"cs_native_b","paidVerified":true}'
for i in $(seq 1 8); do
 (sql -c "select coalesce(acquire_subscription_event('evt_race','customer.subscription.updated','$a','sub_native_a',now())::text,'none')" >"$tmp/claim$i" 2>"$tmp/claim$i.err") &
done
wait
for f in "$tmp"/claim[1-8].err; do [[ ! -s "$f" ]] || { cat "$f"; exit 1; }; done
[[ "$(grep -l -v '^none$' "$tmp"/claim[1-8] | wc -l | tr -d ' ')" == 1 ]] || { echo "Expected one event lease"; exit 1; }
for i in $(seq 1 8); do
 (sql -c "select reconcile_servonas_subscription('$a',0,'$snapshot_a'::jsonb)" >"$tmp/sync$i" 2>"$tmp/sync$i.err" || true) &
done
wait
[[ "$(grep -l '^reconciled$' "$tmp"/sync[1-8] | wc -l | tr -d ' ')" == 1 ]] || { echo "Expected one concurrent update"; cat "$tmp"/sync*.err; exit 1; }
for f in "$tmp"/sync[1-8].err; do
 [[ ! -s "$f" ]] || grep -q 'Retry fresh Stripe snapshot' "$f" || { cat "$f"; exit 1; }
done
sql -v a="$a" -v b="$b" -v snapshot_b="$snapshot_b" -f "$root/scripts/stripe-integrity-assertions.sql" >/dev/null
for i in $(seq 1 8); do
 (sql -c "select reserve_subscription_checkout('$a','scale','{\"priceId\":\"price_native_s\"}')->>'attempt_id'" >"$tmp/reserve$i" 2>"$tmp/reserve$i.err") &
done
wait
for f in "$tmp"/reserve[1-8].err; do [[ ! -s "$f" ]] || { cat "$f"; exit 1; }; done
[[ "$(cat "$tmp"/reserve[1-8] | sort -u | wc -l | tr -d ' ')" == 1 ]] || { echo "Concurrent checkout reservations diverged"; exit 1; }
echo "Native PostgreSQL assertions: $(sql -c 'select count(*) from stripe_test.assertions'); 8-session lease and reconciliation races passed."
