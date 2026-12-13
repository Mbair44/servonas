#!/usr/bin/env bash
set -euo pipefail

if [[ -n "${PG_BIN_DIR:-}" && -x "$PG_BIN_DIR/bin/psql" ]]; then
  psql_bin="$PG_BIN_DIR/bin/psql"
elif [[ -n "${PG_BIN_DIR:-}" && -x "$PG_BIN_DIR/psql" ]]; then
  # Also accept callers that already pass the bin directory itself.
  psql_bin="$PG_BIN_DIR/psql"
else
  psql_bin="$(command -v psql || true)"
fi
if [[ -z "$psql_bin" || ! -x "$psql_bin" ]]; then
  echo "PostgreSQL psql executable not found (checked PG_BIN_DIR/bin and PATH)" >&2
  exit 127
fi

host="${PGHOST:-127.0.0.1}"
port="${PGPORT:-54322}"
database="${PGDATABASE:-postgres}"
user="${PGUSER:-postgres}"
password="${PGPASSWORD:-postgres}"
common=(-X -v ON_ERROR_STOP=1 -h "$host" -p "$port" -U "$user" -d "$database")
request="12600000-0000-0000-0000-000000000091"
business="12600000-0000-0000-0000-000000000001"
technician="12600000-0000-0000-0000-000000000031"
actor="12600000-0000-0000-0000-000000000011"
log_dir="$(mktemp -d)"

cleanup() {
  local status=$?
  if [[ "${fixture_committed:-false}" == true ]]; then
    if ! PGPASSWORD="$password" "$psql_bin" "${common[@]}" -f scripts/jira126_postgres_fixture_cleanup.sql >/dev/null; then
      echo "Failed to clean committed Jira #126 PostgreSQL fixtures" >&2
      status=1
    fi
  fi
  rm -rf "$log_dir"
  exit "$status"
}
trap cleanup EXIT

# These rows are committed before either assignment session starts, so both
# independent server backends observe the same deterministic operation.
PGPASSWORD="$password" "$psql_bin" "${common[@]}" -f scripts/jira126_postgres_concurrent_setup.sql
fixture_committed=true
operation="$(PGPASSWORD="$password" "$psql_bin" "${common[@]}" -qAtc "select id from public.rental_operations where booking_id='12600000-0000-0000-0000-000000000071' and business_id='$business' and operation_type='delivery' and status='scheduled' order by id limit 1")"
visible="$(PGPASSWORD="$password" "$psql_bin" "${common[@]}" -qAtc "select count(*) from public.rental_operations where id='$operation' and business_id='$business' and status='scheduled'")"
[[ "$visible" == 1 ]] || { echo "Committed Jira #126 operation fixture is not visible" >&2; exit 1; }

sql="begin; set local role authenticated; select pg_backend_pid(); select set_config('request.jwt.claim.sub','$actor',true); select public.set_rental_operation_assignment_v1('$operation','$technician','primary','$request'); commit;"
PGAPPNAME=jira126-concurrency-a PGPASSWORD="$password" "$psql_bin" "${common[@]}" -qAtc "$sql" >"$log_dir/first.log" & first=$!
PGAPPNAME=jira126-concurrency-b PGPASSWORD="$password" "$psql_bin" "${common[@]}" -qAtc "$sql" >"$log_dir/second.log" & second=$!
set +e
wait "$first"; first_status=$?
wait "$second"; second_status=$?
set -e
if [[ "$first_status" -ne 0 || "$second_status" -ne 0 ]]; then
  cat "$log_dir/first.log" "$log_dir/second.log" >&2
  exit 1
fi
first_pid="$(head -n 1 "$log_dir/first.log")"
second_pid="$(head -n 1 "$log_dir/second.log")"
[[ -n "$first_pid" && -n "$second_pid" && "$first_pid" != "$second_pid" ]] || {
  echo "Concurrency calls did not use two distinct PostgreSQL backends" >&2
  exit 1
}
cat "$log_dir/first.log" "$log_dir/second.log" >"$log_dir/results.log"
grep -Eq '"replayed": false' "$log_dir/results.log"
grep -Eq '"replayed": true' "$log_dir/results.log"

counts="$(PGPASSWORD="$password" "$psql_bin" "${common[@]}" -qAtc "select count(*)||':'||(select count(*) from public.rental_operation_assignments where operation_id='$operation' and is_active and technician_id='$technician') from public.rental_operation_assignment_events where operation_id='$operation' and actor_id='$actor' and request_id='$request'")"
[[ "$counts" == "1:1" ]] || { echo "Expected one durable request event and one active assignment; got $counts" >&2; exit 1; }
echo "PASS: independent authenticated sessions committed one idempotent assignment event"
