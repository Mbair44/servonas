#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 54322 && "${PGDATABASE:-}" == postgres ]] || {
  echo "Run only against the disposable CI Supabase stack" >&2; exit 1;
}
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
psql -X -v ON_ERROR_STOP=1 -f "$root/scripts/phase2-native.sql"
actor=a0000000-0000-4000-8000-000000000011
other=a0000000-0000-4000-8000-000000000012
provision() {
  psql -X -qAt -v ON_ERROR_STOP=1 -c "set request.jwt.claim.sub='$actor'; set role authenticated; begin; select public.provision_customer_onboarding('Native Rentals','new'); select pg_sleep(1); commit;"
}
provision > "$tmp/a" &
pid_a=$!
provision > "$tmp/b" &
pid_b=$!
wait "$pid_a"
wait "$pid_b"
business="$(head -n 1 "$tmp/a")"
[[ "$business" == "$(head -n 1 "$tmp/b")" ]] || { echo "Concurrent provisioning diverged"; exit 1; }
request=33333333-3333-4333-8333-333333333311
rent() {
  psql -X -qAt -v ON_ERROR_STOP=1 -c "set request.jwt.claim.sub='$actor'; set role authenticated; begin; select public.phase2c_create_rental('$business','$request','Castle','Bounce',12500,2); select pg_sleep(1); commit;"
}
rent > "$tmp/c" &
pid_c=$!
rent > "$tmp/d" &
pid_d=$!
wait "$pid_c"
wait "$pid_d"
item="$(head -n 1 "$tmp/c")"
[[ "$item" == "$(head -n 1 "$tmp/d")" ]] || { echo "Concurrent rental creation diverged"; exit 1; }
provision_distinct() {
  psql -X -qAt -v ON_ERROR_STOP=1 -c "set request.jwt.claim.sub='$1'; set role authenticated; begin; select public.provision_customer_onboarding('Separate Rentals','new'); select pg_sleep(1); commit;"
}
provision_distinct a0000000-0000-4000-8000-000000000015 > "$tmp/e" &
pid_e=$!
provision_distinct a0000000-0000-4000-8000-000000000016 > "$tmp/f" &
pid_f=$!
wait "$pid_e"
wait "$pid_f"
business_e="$(head -n 1 "$tmp/e")"
business_f="$(head -n 1 "$tmp/f")"
[[ -n "$business_e" && -n "$business_f" && "$business_e" != "$business_f" ]] || { echo "Distinct provisioning failed"; exit 1; }
reserve() {
  psql -X -qAt -v ON_ERROR_STOP=1 -c "set request.jwt.claim.sub='$1'; set role authenticated; begin; select public.phase2d_reserve_address('$2','shared-native-address'); select pg_sleep(1); commit;"
}
reserve a0000000-0000-4000-8000-000000000015 "$business_e" > "$tmp/g" 2> "$tmp/g.err" &
pid_g=$!
reserve a0000000-0000-4000-8000-000000000016 "$business_f" > "$tmp/h" 2> "$tmp/h.err" &
pid_h=$!
result_g=0
result_h=0
wait "$pid_g" || result_g=$?
wait "$pid_h" || result_h=$?
[[ "$result_g" != "$result_h" ]] || { echo "Expected one hostname winner"; exit 1; }
grep -q 'duplicate key value' "$tmp/g.err" "$tmp/h.err" || { echo "Unexpected reservation failure"; cat "$tmp/g.err" "$tmp/h.err"; exit 1; }
psql -X -v ON_ERROR_STOP=1 -v business="$business" -v item="$item" -v business_e="$business_e" -v business_f="$business_f" -f "$root/scripts/phase2-native-assertions.sql"
echo "Independent sessions verified duplicate retries, distinct tenants and one hostname winner."
