#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C LANG=C
cd "$(dirname "$0")/.."
# Only explicitly provisioned Jira 183 sandbox credentials are accepted.
fixture_only=false
if [[ "${1:-}" == "--fixture-only" ]]; then
 fixture_only=true
 JIRA183_STRIPE_TEST_ACCOUNT_ID=acct_fixture
else
[[ "${JIRA183_STRIPE_TEST_SECRET_KEY:-}" == sk_test_* ]] || { echo "Dedicated Stripe test secret required" >&2; exit 1; }
[[ "${JIRA183_STRIPE_TEST_ACCOUNT_ID:-}" == acct_* ]] || { echo "Stripe test connected account required" >&2; exit 1; }
fi
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
pgbin="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
tempdir="$(mktemp -d /private/tmp/jira183-stripe-pg-XXXXXX)"
cleanup() {
 "${pgbin}/pg_ctl" -D "$tempdir/data" -m fast -w stop >/dev/null 2>&1 || true
 rm -rf "$tempdir"
}
trap cleanup EXIT
"${pgbin}/initdb" -D "$tempdir/data" -A trust --no-locale >/dev/null
"${pgbin}/pg_ctl" -D "$tempdir/data" -l "$tempdir/server.log" -o "-c listen_addresses='' -k $tempdir" -w start >/dev/null
psql_local=("${pgbin}/psql" -X -h "$tempdir" -d postgres -v ON_ERROR_STOP=1)
"${psql_local[@]}" -f tests/fixtures/jira183_schema.sql >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261226001333_jira183_failure_reconciliation.sql >/dev/null
# Bind the designated sandbox account to the disposable synthetic tenant only.
sed '/^do \$\$/,$d' tests/fixtures/jira183_behavior.sql | sed "s/'acct_test'/:'stripe_account'/g" > "$tempdir/seed.sql"
"${psql_local[@]}" -v "stripe_account=$JIRA183_STRIPE_TEST_ACCOUNT_ID" -f "$tempdir/seed.sql" >/dev/null
"${psql_local[@]}" -v "stripe_account=$JIRA183_STRIPE_TEST_ACCOUNT_ID" -f tests/fixtures/jira183_stripe_tenant.sql >/dev/null
"${psql_local[@]}" -f tests/fixtures/jira183_projection_schema.sql >/dev/null
sed -n '/create or replace function public.reconcile_booking_after_payment()/,/for each row execute function public.reconcile_booking_after_payment();/p' supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql > "$tempdir/aggregate.sql"
"${psql_local[@]}" -f "$tempdir/aggregate.sql" >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql >/dev/null
sed -n '/^create or replace function public.record_rental_stripe_payment(/,/^revoke all on function public.record_rental_stripe_payment(/p' supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql > "$tempdir/record.sql"
"${psql_local[@]}" -f "$tempdir/record.sql" >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261226003122_jira183_booking_payment_projection.sql >/dev/null
if [[ "$fixture_only" == true ]]; then
 "${psql_local[@]}" -c "select status from payments where id='00000000-0000-0000-0000-000000000004';" >/dev/null
 echo "PASS: Stripe lifecycle disposable fixture setup only"
 exit 0
fi
if [[ "${JIRA183_HOSTED_CHECKOUT:-false}" == true ]]; then
 "${psql_local[@]}" -f tests/fixtures/jira183_hosted_schema.sql >/dev/null
 JIRA183_PSQL="${pgbin}/psql" JIRA183_PG_SOCKET="$tempdir" node --import tsx scripts/jira183-hosted-checkout.ts
else
 JIRA183_PSQL="${pgbin}/psql" JIRA183_PG_SOCKET="$tempdir" node --import tsx scripts/jira183-stripe-test-mode.ts
fi
