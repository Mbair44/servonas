#!/usr/bin/env bash
# Run only against a fresh, disposable local PostgreSQL cluster/database.
set -euo pipefail
: "${PHASE2B_TEST_DATABASE_URL:?Set a disposable local phase2b_test database URL}"
node -e 'const u=new URL(process.env.PHASE2B_TEST_DATABASE_URL);if(!["postgres:","postgresql:"].includes(u.protocol)||!["localhost","127.0.0.1","[::1]"].includes(u.hostname)||u.search||u.hash||!/^phase2b_test[a-z0-9_]*$/.test(u.pathname.slice(1)))process.exit(1)' || {
 echo "Expected a local phase2b_test database URL" >&2; exit 1;
}
unset PGHOST PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE
psql_test(){ psql "$PHASE2B_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 "$@"; }
if [[ "$(psql_test -Atqc "select count(*) from pg_tables where schemaname in ('public','auth')")" != 0 ]]; then
 echo "Database must be empty" >&2; exit 1
fi
tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT
psql_test -f tests/fixtures/phase2b-onboarding.sql > "$tmpdir/fixture.log"
awk '/^create or replace function public[.]create_business_workspace[(]/,/^end[$][$];/' \
 supabase/migrations/20260727001000_epic_2_1_checkpoint_1_onboarding_foundation.sql > "$tmpdir/base.sql"
test -s "$tmpdir/base.sql"
psql_test -f "$tmpdir/base.sql" > "$tmpdir/base.log"
psql_test -f supabase/migrations/20261218042106_phase2b_verified_onboarding.sql > "$tmpdir/migration.log"
psql_test -qc "insert into auth.users values('11111111-1111-4111-8111-111111111111','a@example.com',now())"
claim_sql="begin; set local request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'; set local role authenticated; select provision_customer_onboarding('Concurrent Co','new');"
printf '%s\n' "$claim_sql" "select pg_sleep(1);" "commit;" | psql_test -Atq > "$tmpdir/first" &
first=$!
printf '%s\n' "$claim_sql" "commit;" | psql_test -Atq > "$tmpdir/second" &
second=$!
wait "$first"
wait "$second"
first_id="$(grep -E '^[0-9a-f-]{36}$' "$tmpdir/first")"
second_id="$(grep -E '^[0-9a-f-]{36}$' "$tmpdir/second")"
test -n "$first_id"
test "$first_id" = "$second_id"
counts="$(psql_test -Atqc 'select (select count(*) from businesses),(select count(*) from business_members),(select count(*) from business_entitlements),(select count(*) from customer_onboarding),(select count(*) from business_website_settings)')"
test "$counts" = "1|1|1|1|1"
echo "PASS: independent sessions returned the same workspace; counts $counts"
