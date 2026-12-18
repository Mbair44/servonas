#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
pg_bin="${PG_BIN_DIR:-$(pg_config --bindir)}"
fixture_dir="$(mktemp -d "${TMPDIR:-/tmp}/p0-payment.XXXXXXXX")"
cleanup() {
 if [[ -f "$fixture_dir/data/postmaster.pid" ]]; then "$pg_bin/pg_ctl" -D "$fixture_dir/data" -m immediate stop >/dev/null 2>&1 || true; fi
 rm -rf "$fixture_dir"
}
trap cleanup EXIT
"$pg_bin/initdb" -D "$fixture_dir/data" -A trust --no-locale >/dev/null
"$pg_bin/pg_ctl" -D "$fixture_dir/data" -l "$fixture_dir/server.log" -o "-c listen_addresses='' -k $fixture_dir" -w start >/dev/null
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
psql_local=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$fixture_dir" -d postgres)
"${psql_local[@]}" -f scripts/p0_completion_payment_fixture.sql >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261217060000_p0_completion_payment_claim.sql >/dev/null
# Grant only the canonical RPC to the fixture service role.
"${psql_local[@]}" -f supabase/migrations/20261217060001_p0_verified_payment_retry.sql >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261217060003_p0_completion_billing_receipts.sql >/dev/null
"${psql_local[@]}" -f scripts/p0_completion_payment_seed.sql >/dev/null
"${psql_local[@]}" -f scripts/p0_completion_payment_behavioral.sql
"${psql_local[@]}" -f scripts/p0_completion_payment_coordination.sql >/dev/null
"${psql_local[@]}" -c 'truncate completed_job_payment_operations,payment_attempts,payments' >/dev/null
cat > "$fixture_dir/claim.sql" <<'SQL'
begin;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true) \gset
select p0_test_claim() as claim \gset
select pg_sleep(2);
commit;
SQL
"${psql_local[@]}" -f "$fixture_dir/claim.sql" > "$fixture_dir/first.log" 2>&1 &
first=$!
trap 'kill "$first" 2>/dev/null || true; cleanup' EXIT
ready=0
for attempt in {1..80}; do
 sleeping=$("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'")
 if [[ "$sleeping" == 1 ]]; then ready=1; break; fi
 if ! kill -0 "$first" 2>/dev/null; then break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then cat "$fixture_dir/first.log" >&2; exit 1; fi
"${psql_local[@]}" -c "set role service_role; select set_config('request.jwt.claim.role','service_role',false); select p0_test_claim();" >/dev/null
wait "$first" || { cat "$fixture_dir/first.log" >&2; exit 1; }
count=$("${psql_local[@]}" -Atc 'select count(*) from completed_job_payment_operations')
[[ "$count" == 1 ]] || { echo 'Duplicate payment operations' >&2; exit 1; }
echo 'PASS: payment authorization, stale/zero balance, pending ledger, replay and concurrent claim'
