#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${PG_BIN_DIR:-}" ]]; then
  pg_bin="$PG_BIN_DIR"
else
  pg_bin="$(pg_config --bindir)"
fi
for executable in initdb pg_ctl psql; do
  [[ -x "$pg_bin/$executable" ]] || { echo "Missing $pg_bin/$executable" >&2; exit 1; }
done
fixture_dir="$(mktemp -d "${TMPDIR:-/tmp}/p0-return.XXXXXXXX")"
cleanup() {
  if [[ -f "$fixture_dir/data/postmaster.pid" ]]; then
    "$pg_bin/pg_ctl" -D "$fixture_dir/data" -m immediate stop >/dev/null 2>&1 || true
  fi
  rm -rf "$fixture_dir"
}
trap cleanup EXIT
"$pg_bin/initdb" -D "$fixture_dir/data" -A trust --no-locale >/dev/null
"$pg_bin/pg_ctl" -D "$fixture_dir/data" -l "$fixture_dir/server.log" -o "-c listen_addresses='' -k $fixture_dir" -w start >/dev/null
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
psql_local=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$fixture_dir" -d postgres)
"${psql_local[@]}" -f scripts/p0_rental_return_fixture.sql >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261217050000_p0_rental_return_custody.sql >/dev/null
"${psql_local[@]}" -f scripts/p0_rental_return_behavioral.sql

bash scripts/test-p0-rental-return-concurrent.sh "$pg_bin" "$fixture_dir"
bash scripts/test-p0-rental-availability-concurrent.sh "$pg_bin" "$fixture_dir"
