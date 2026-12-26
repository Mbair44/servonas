#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
pgbin="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
tempdir="$(mktemp -d /private/tmp/jira183-pg-XXXXXX)"
"${pgbin}/initdb" -D "$tempdir/data" -A trust --no-locale >/dev/null
"${pgbin}/pg_ctl" -D "$tempdir/data" -l "$tempdir/server.log" -o "-c listen_addresses='' -k $tempdir" -w start >/dev/null
trap '"${pgbin}/pg_ctl" -D "$tempdir/data" -m fast -w stop >/dev/null' EXIT
for file in tests/fixtures/jira183_schema.sql supabase/migrations/20261226001333_jira183_failure_reconciliation.sql tests/fixtures/jira183_behavior.sql; do
 "${pgbin}/psql" -X -h "$tempdir" -d postgres -v ON_ERROR_STOP=1 -f "$file"
done

# Two independent sessions contend for the same event. The second must see
# the committed lease after the first transaction releases its row lock.
psql_local=("${pgbin}/psql" -X -h "$tempdir" -d postgres -v ON_ERROR_STOP=1)
"${psql_local[@]}" -Atc "begin; select set_config('request.jwt.claim.role','service_role',true); select disposition from claim_invoice_webhook_event('evt_race','acct_test','payment_intent.succeeded','hash','pay'); select pg_sleep(2); commit;" > "$tempdir/first.log" &
first=$!
ready=0
for attempt in {1..80}; do
 if [[ $("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'") == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then wait "$first"; echo "Concurrent fixture did not start" >&2; exit 1; fi
result=$("${psql_local[@]}" -Atc "select set_config('request.jwt.claim.role','service_role',false); select disposition from claim_invoice_webhook_event('evt_race','acct_test','payment_intent.succeeded','hash','pay');")
wait "$first"
[[ "$result" == *busy ]] || { echo "Duplicate event claim: $result" >&2; exit 1; }
echo "PASS: concurrent webhook claim"
