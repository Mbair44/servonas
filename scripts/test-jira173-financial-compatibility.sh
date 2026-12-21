#!/usr/bin/env bash
# Run only against a disposable, local PostgreSQL instance.
set -euo pipefail
cd "$(dirname "$0")/.."
pg_bin="${PG_BIN_DIR:-$(pg_config --bindir)}"
tmp="$(mktemp -d /tmp/j173-XXXXXX)"
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGDATABASE PGPASSWORD DATABASE_URL SUPABASE_DB_URL
export PGHOST="$tmp/socket" PGPORT=55479 PGUSER=postgres
mkdir "$PGHOST"
cleanup() {
  "$pg_bin/pg_ctl" -D "$tmp/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
"$pg_bin/initdb" -D "$tmp/data" -U postgres -A trust --no-locale >/dev/null
"$pg_bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-k $PGHOST -p $PGPORT -c listen_addresses=" -w start >/dev/null
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'create role anon; create role authenticated; create role service_role bypassrls;' >/dev/null
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'create database jira173_test_compatibility;' >/dev/null
awk '/^set role authenticated;/{exit}{print}' tests/fixtures/jira173-financial/legacy_details.sql > "$tmp/legacy-setup.sql"
sed -n '/^set role authenticated;/,$p' tests/fixtures/jira173-financial/legacy_details.sql > "$tmp/legacy-test.sql"
psql -X -v ON_ERROR_STOP=1 -d jira173_test_compatibility \
  -f tests/fixtures/jira173/schema.sql \
  -f tests/fixtures/jira173-financial/schema.sql \
  -f "$tmp/legacy-setup.sql" \
  -f tests/fixtures/jira173-financial/reporting-baseline.sql \
  -f supabase/migrations/20261220190000_jira173_dashboard_preferences.sql \
  -f supabase/migrations/20261220234024_jira173_financial_dashboard.sql \
  -f tests/fixtures/jira173-financial/behavior.sql \
  -f "$tmp/legacy-test.sql" \
  -f tests/fixtures/jira173-financial/operational_counts.sql >/dev/null
echo "Jira 173 financial compatibility and security checks passed."
