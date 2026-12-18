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
psql -X -v ON_ERROR_STOP=1 -v business="$business" -v item="$item" -f "$root/scripts/phase2-native-assertions.sql"
echo "Independent-session provisioning and rental retries returned identical IDs."
