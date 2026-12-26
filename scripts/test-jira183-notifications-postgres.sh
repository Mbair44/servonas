#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
pgbin="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
tempdir="$(mktemp -d /private/tmp/jira183-notify-pg-XXXXXX)"
cleanup() {
 "${pgbin}/pg_ctl" -D "$tempdir/data" -m fast -w stop >/dev/null 2>&1 || true
 rm -rf "$tempdir"
}
trap cleanup EXIT
"${pgbin}/initdb" -D "$tempdir/data" -A trust --no-locale >/dev/null
"${pgbin}/pg_ctl" -D "$tempdir/data" -l "$tempdir/server.log" -o "-c listen_addresses='' -k $tempdir" -w start >/dev/null
psql=("${pgbin}/psql" -X -h "$tempdir" -d postgres -v ON_ERROR_STOP=1)
"${psql[@]}" -f tests/fixtures/jira183_schema.sql >/dev/null
"${psql[@]}" -f supabase/migrations/20261226001333_jira183_failure_reconciliation.sql >/dev/null
"${psql[@]}" -f tests/fixtures/jira183_notification_schema.sql >/dev/null
sed -n '/^create function public.booking_notification_workspace_role(/,/^grant execute on function public.booking_notification_workspace_role/p' supabase/migrations/20261217000400_jira171_booking_dispatch.sql > "$tempdir/role.sql"
"${psql[@]}" -f "$tempdir/role.sql" >/dev/null
"${psql[@]}" -f supabase/migrations/20261226032522_jira183_failure_notifications.sql >/dev/null
"${psql[@]}" -f tests/fixtures/jira183_notification_behavior.sql >/dev/null
# Reopen only synthetic claims to exercise the actual worker with stubbed providers.
"${psql[@]}" -c "update payment_failure_deliveries set status='pending',started_at=null; update business_members set role='admin' where user_id='00000000-0000-0000-0000-000000000012';" >/dev/null
JIRA183_FAILURE_DELIVERY_MODE=live JIRA183_PSQL="${pgbin}/psql" JIRA183_PG_SOCKET="$tempdir" node --import "${JIRA183_TSX_LOADER:-tsx}" scripts/jira183-notification-worker-fixture.ts
"${psql[@]}" -c "update payment_failure_deliveries set status='submitting',started_at=now() where status='accepted';" >/dev/null
# A second worker must not claim the same row while the first holds its lock.
"${psql[@]}" -c "insert into payment_failure_deliveries(business_id,incident_id,channel,recipient_id,installation_id) select business_id,id,'push','00000000-0000-0000-0000-000000000011','race' from payment_failure_incidents order by verified_at desc limit 1" >/dev/null
"${psql[@]}" -Atc "begin; select id from claim_payment_failure_deliveries(1); select pg_sleep(2); commit;" > "$tempdir/claim-first.log" &
first=$!
ready=0
for attempt in {1..80}; do
 if [[ $( "${psql[@]}" -Atc "select count(*) from pg_stat_activity where wait_event='PgSleep'" ) == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then wait "$first"; echo "Concurrent claim did not start" >&2; exit 1; fi
remaining=$("${psql[@]}" -Atc "select count(*) from claim_payment_failure_deliveries(1)")
wait "$first"
[[ "$remaining" == 0 ]] || { echo "Duplicate notification claim" >&2; exit 1; }

# Install the actual canonical booking/payment projection and replay a payment.
"${psql[@]}" -c "alter table bookings drop column customer_id; drop function auth.uid()" >/dev/null
"${psql[@]}" -f tests/fixtures/jira183_projection_schema.sql >/dev/null
"${psql[@]}" -f tests/fixtures/jira183_notification_paid_seed.sql >/dev/null
sed -n '/^create function public.booking_job_payment_projection(/,/^on public.bookings for each row execute function public.sync_booking_job_payment_projection();/p' supabase/migrations/20261226003122_jira183_booking_payment_projection.sql > "$tempdir/projection.sql"
"${psql[@]}" -f "$tempdir/projection.sql" >/dev/null
"${psql[@]}" -c "create trigger reconcile_booking_after_payment_trigger after insert or update of status on payments for each row execute function reconcile_booking_after_payment()" >/dev/null
sed -n '/^create or replace function public.record_rental_stripe_payment(/,/^revoke all on function public.record_rental_stripe_payment(/p' supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql > "$tempdir/record.sql"
"${psql[@]}" -f "$tempdir/record.sql" >/dev/null
"${psql[@]}" -f tests/fixtures/jira183_notification_paid.sql >/dev/null
"${psql[@]}" -v business_id=00000000-0000-0000-0000-000000000001 -At -f docs/jira183/historical-failure-audit.sql > "$tempdir/audit.log"
grep -q '139' "$tempdir/audit.log"
echo 'PASS: notification incident, authorization, concurrent claims, canonical payment replay and resolution'
