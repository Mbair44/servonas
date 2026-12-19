#!/usr/bin/env bash
# Focused native tests only. Requires a fresh disposable local database.
set -euo pipefail
: "${PHASE2C_TEST_DATABASE_URL:?Set a local disposable phase2c_test database URL}"
node -e 'const u=new URL(process.env.PHASE2C_TEST_DATABASE_URL);if(!["postgres:","postgresql:"].includes(u.protocol)||!["localhost","127.0.0.1","[::1]"].includes(u.hostname)||u.search||u.hash||!/^phase2c_test[a-z0-9_]*$/.test(u.pathname.slice(1)))process.exit(1)'
unset PGHOST PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE
db(){ psql "$PHASE2C_TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 "$@"; }
test "$(db -Atqc "select count(*) from pg_tables where schemaname in ('public','auth')")" = 0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
db -f tests/fixtures/phase2b-onboarding.sql > "$tmp/fixture"
awk '/^create or replace function public[.]create_business_workspace[(]/,/^end[$][$];/' supabase/migrations/20260727001000_epic_2_1_checkpoint_1_onboarding_foundation.sql > "$tmp/base.sql"
test -s "$tmp/base.sql"
db -f "$tmp/base.sql" > "$tmp/base"
db -f supabase/migrations/20261218042106_phase2b_verified_onboarding.sql > "$tmp/phase2b"
db -f tests/fixtures/phase2c-rental.sql > "$tmp/fixture2"
db -f supabase/migrations/20261218140146_phase2c_rental_activation.sql > "$tmp/phase2c"
uid=11111111-1111-4111-8111-111111111111
req=33333333-3333-4333-8333-333333333333
db -qc "insert into auth.users values('$uid','a@example.com',now())"
actor="begin; set local request.jwt.claim.sub='$uid'; set local role authenticated;"
printf '%s\n' "$actor select provision_customer_onboarding('Concurrent Rentals','new');" 'select pg_sleep(1); commit;' | db -Atq > "$tmp/a" &
a=$!
printf '%s\n' "$actor select provision_customer_onboarding('Concurrent Rentals','new'); commit;" | db -Atq > "$tmp/b" &
b=$!
wait "$a"
wait "$b"
id=$(grep -E '^[0-9a-f-]{36}$' "$tmp/a")
test -n "$id"
test "$id" = "$(grep -E '^[0-9a-f-]{36}$' "$tmp/b")"
printf '%s\n' "$actor select phase2c_create_rental('$id','$req','Castle','Bounce',1000,2); select pg_sleep(1); commit;" | db -Atq > "$tmp/c" &
c=$!
printf '%s\n' "$actor select phase2c_create_rental('$id','$req','Castle','Bounce',1000,2); commit;" | db -Atq > "$tmp/d" &
d=$!
wait "$c"
wait "$d"
test "$(grep -E '^[0-9a-f-]{36}$' "$tmp/c")" = "$(grep -E '^[0-9a-f-]{36}$' "$tmp/d")"
counts=$(db -Atqc "select (select count(*) from businesses),(select count(*) from business_members),(select count(*) from business_entitlements where status='active' and entitlement_key='starter'),(select count(*) from inventory_items),(select count(*) from customer_rental_drafts)")
test "$counts" = '1|1|1|1|1'
db -v business_id="$id" -f tests/fixtures/phase2c-native-assertions.sql > "$tmp/assertions"
echo "PASS: native ACL, isolation and rollback assertions"
echo "PASS: two independent provisioning sessions and two rental sessions; counts $counts"
