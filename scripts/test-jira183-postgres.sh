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

# Install the production booking aggregate trigger and candidate projection.
psql_local=("${pgbin}/psql" -X -h "$tempdir" -d postgres -v ON_ERROR_STOP=1)
"${psql_local[@]}" -f tests/fixtures/jira183_projection_schema.sql
sed -n '/create or replace function public.reconcile_booking_after_payment()/,/for each row execute function public.reconcile_booking_after_payment();/p' supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql > "$tempdir/aggregate.sql"
"${psql_local[@]}" -f "$tempdir/aggregate.sql"
"${psql_local[@]}" -f supabase/migrations/20261217060002_p0_checkout_collection_coordination.sql
# Install the actual canonical payment RPC for the synthetic checkout replay.
sed -n '/^create or replace function public.record_rental_stripe_payment(/,/^revoke all on function public.record_rental_stripe_payment(/p' supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql > "$tempdir/record.sql"
"${psql_local[@]}" -f "$tempdir/record.sql"
"${psql_local[@]}" -f supabase/migrations/20261226003122_jira183_booking_payment_projection.sql
"${psql_local[@]}" -f tests/fixtures/jira183_projection_behavior.sql
"${psql_local[@]}" -c "update jobs set payment_status='partially_paid' where id='00000000-0000-0000-0000-000000000002';" >/dev/null
"${psql_local[@]}" -v business_id=00000000-0000-0000-0000-000000000001 -At -f docs/jira183/job-payment-status-preview.sql > "$tempdir/preview.log"
grep -q 'partially_paid|paid' "$tempdir/preview.log"
"${psql_local[@]}" -c "update jobs set payment_status='paid' where id='00000000-0000-0000-0000-000000000002';" >/dev/null
echo "PASS: read-only tenant preview"
sed -n '/create or replace function public.technician_operational_payment_summary_v2/,/grant execute on function public.technician_operational_payment_summary_v2/p' supabase/migrations/20261212000100_jira127_operational_payment_summary_v2.sql > "$tempdir/native.sql"
"${psql_local[@]}" -f "$tempdir/native.sql"
"${psql_local[@]}" -f tests/fixtures/jira183_native_behavior.sql
echo "PASS: synthetic recovery and job projection"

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

# Two independent checkout claims contend on the same booking lock.
"${psql_local[@]}" -c "insert into bookings(id,business_id,status,total_cents,amount_paid_cents,balance_due_cents) values('00000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000001','completed',18500,0,18500);" >/dev/null
"${psql_local[@]}" -c "insert into payments(id,business_id,booking_id,provider,provider_account_id,amount_cents,status) values(gen_random_uuid(),'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000009','stripe','acct_test',9250,'succeeded');" >/dev/null
"${psql_local[@]}" -Atc "begin; select set_config('request.jwt.claim.role','service_role',true); select claim_jira183_booking_checkout('00000000-0000-0000-0000-000000000001',id,9250,'race-first',updated_at) from bookings where id='00000000-0000-0000-0000-000000000009'; select pg_sleep(2); commit;" > "$tempdir/checkout-first.log" &
first=$!
ready=0
for attempt in {1..80}; do
 if [[ $("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'") == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then wait "$first"; echo "Checkout race did not start" >&2; exit 1; fi
if "${psql_local[@]}" -Atc "select set_config('request.jwt.claim.role','service_role',false); select claim_jira183_booking_checkout('00000000-0000-0000-0000-000000000001',id,9250,'race-second',updated_at) from bookings where id='00000000-0000-0000-0000-000000000009';" > "$tempdir/checkout-second.log" 2>&1; then
 wait "$first"; echo "Concurrent checkout incorrectly accepted" >&2; exit 1
fi
wait "$first"
grep -q 'Checkout already active' "$tempdir/checkout-second.log"
echo "PASS: concurrent checkout claim"

# A committed amendment wins the shared lock before a stale customer claim.
"${psql_local[@]}" -c "insert into bookings(id,business_id,status,total_cents,amount_paid_cents,balance_due_cents,updated_at) values('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','completed',18500,0,18500,'2020-01-01Z');" >/dev/null
"${psql_local[@]}" -c "insert into payments(id,business_id,booking_id,provider,provider_account_id,amount_cents,status) values(gen_random_uuid(),'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010','stripe','acct_test',9250,'succeeded'); update bookings set updated_at='2020-01-01Z' where id='00000000-0000-0000-0000-000000000010';" >/dev/null
"${psql_local[@]}" -Atc "begin; select lock_booking_financial_operations('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010'); update bookings set total_cents=20000,balance_due_cents=10750,updated_at=now() where id='00000000-0000-0000-0000-000000000010'; select pg_sleep(2); commit;" > "$tempdir/amendment.log" &
first=$!
ready=0
for attempt in {1..80}; do
 if [[ $("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'") == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then wait "$first"; echo "Amendment race did not start" >&2; exit 1; fi
if "${psql_local[@]}" -Atc "select set_config('request.jwt.claim.role','service_role',false); select claim_jira183_booking_checkout('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010',9250,'stale-amendment','2020-01-01Z');" > "$tempdir/amendment-claim.log" 2>&1; then
 wait "$first"; echo "Stale amendment claim accepted" >&2; exit 1
fi
wait "$first"
grep -q 'Booking obligation changed' "$tempdir/amendment-claim.log"
echo "PASS: amendment versus stale checkout claim"

# Exercise the existing financial receipt uniqueness index with two sessions.
"${psql_local[@]}" -c "create table financial_notification_events(invoice_id uuid,event_type text,payment_id uuid,refund_id uuid);" >/dev/null
sed -n '/^create unique index if not exists financial_notification_dedupe/,+1p' supabase/migrations/20260724000900_epic_6_checkpoints_11_13_completion.sql > "$tempdir/receipt-index.sql"
"${psql_local[@]}" -f "$tempdir/receipt-index.sql"
"${psql_local[@]}" -Atc "begin; insert into financial_notification_events values('00000000-0000-0000-0000-000000000001','receipt_sent','00000000-0000-0000-0000-000000000002',null); select pg_sleep(2); commit;" > "$tempdir/receipt-first.log" &
first=$!
ready=0
for attempt in {1..80}; do
 if [[ $("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'") == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then wait "$first"; echo "Receipt race did not start" >&2; exit 1; fi
if "${psql_local[@]}" -c "insert into financial_notification_events values('00000000-0000-0000-0000-000000000001','receipt_sent','00000000-0000-0000-0000-000000000002',null);" > "$tempdir/receipt-second.log" 2>&1; then
 wait "$first"; echo "Duplicate receipt accepted" >&2; exit 1
fi
wait "$first"
grep -q 'duplicate key' "$tempdir/receipt-second.log"
receipt_count=$("${psql_local[@]}" -Atc "select count(*) from financial_notification_events")
[[ "$receipt_count" == 1 ]]
echo "PASS: concurrent canonical receipt deduplication index"

# Verify the invoice-backed path as well as direct rental payments.
sed -n '/^create or replace function public.reconcile_invoice_online_payment(/,/^revoke all on function public.reconcile_invoice_online_payment(/p' supabase/migrations/20260724000700_epic_6_checkpoint_9_online_payments.sql > "$tempdir/invoice.sql"
"${psql_local[@]}" -f "$tempdir/invoice.sql" >/dev/null
"${psql_local[@]}" -f tests/fixtures/jira183_invoice_behavior.sql >/dev/null
echo "PASS: invoice-backed payment and replay projection"
