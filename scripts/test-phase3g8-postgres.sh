#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
pg_bin="${PG_BIN_DIR:-$(dirname "$(command -v initdb)")}"
tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/phase3g8-pg.XXXXXX")"
cleanup() {
  "$pg_bin/pg_ctl" -D "$tmp_dir/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$tmp_dir"
}
trap cleanup EXIT
"$pg_bin/initdb" -D "$tmp_dir/data" --auth=trust --no-locale -c shared_memory_type=mmap -c dynamic_shared_memory_type=posix >/dev/null
"$pg_bin/pg_ctl" -D "$tmp_dir/data" -l "$tmp_dir/server.log" -o "-c shared_memory_type=mmap -c dynamic_shared_memory_type=posix -c listen_addresses='' -c unix_socket_directories='$tmp_dir'" -w start >/dev/null
for file in scripts/phase3g8-registration-guard-test.sql supabase/migrations/20261220153038_phase3g8_registration_guard.sql scripts/phase3g8-registration-guard-assert.sql; do
  "$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$tmp_dir" -U "$(id -un)" -d postgres -f "$file"
done
echo "Native PostgreSQL registration guard validation passed."
