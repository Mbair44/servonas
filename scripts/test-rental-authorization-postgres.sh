#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d "${TMPDIR:-/private/tmp}/rental-auth.XXXXXXXX")
bin=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
cleanup(){ "$bin/pg_ctl" -D "$tmp/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
mkdir "$tmp/socket"
"$bin/initdb" -D "$tmp/data" -A trust --no-locale >/dev/null
"$bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-k $tmp/socket -p 55438 -c listen_addresses=''" start >/dev/null || { cat "$tmp/server.log"; exit 1; }
for file in tests/fixtures/jira127-phase2/schema.sql tests/fixtures/rental-authorization/setup.sql \
 supabase/migrations/20261210001000_ticket39_shared_financial_lock.sql \
 supabase/migrations/20261226000100_jira127_authorization_candidate.sql \
 tests/fixtures/rental-authorization/behavior.sql; do
 "$bin/psql" -h "$tmp/socket" -p 55438 -d postgres -v ON_ERROR_STOP=1 -f "$root/$file" >/dev/null
done
echo "Rental authorization PostgreSQL checks passed"
