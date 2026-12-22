#!/usr/bin/env bash
set -euo pipefail
# Uses a private Unix socket and a fresh PostgreSQL cluster.
pg="${PG_BIN:-/opt/homebrew/opt/postgresql@16/bin}"
if [[ ! -x "$pg/initdb" ]]; then
  echo "Set PG_BIN to the PostgreSQL 16 bin directory." >&2
  exit 2
fi
root="$(mktemp -d /private/tmp/servonas-6d-pg.XXXXXX)"
cleanup(){ "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
mkdir "$root/socket"
"$pg/initdb" -D "$root/data" -A trust -U postgres >/dev/null
"$pg/pg_ctl" -D "$root/data" -o "-h '' -k $root/socket -p 55439" -w start >/dev/null
for file in tests/fixtures/phase6d-timekeeping.sql supabase/migrations/20261128000400_workforce_timekeeping_foundation.sql tests/fixtures/phase6d-timekeeping-acceptance.sql supabase/migrations/20261222133752_mobile_punch_location.sql tests/fixtures/phase6d1-location-acceptance.sql; do
  "$pg/psql" -X -v ON_ERROR_STOP=1 -h "$root/socket" -p 55439 -U postgres -d postgres -f "$file" >/dev/null
done
echo "PASS: isolated PostgreSQL punch, GPS, retry, duration and tenant checks"
