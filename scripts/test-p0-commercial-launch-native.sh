#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PGPASSWORD:-}" == postgres ]] || { echo "Disposable CI Supabase only" >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql(){ psql -X -qAt -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
sql -f "$root/scripts/p0-commercial-launch-native.sql" >/dev/null
sql -f "$root/scripts/p0-billing-notification-reliability-native.sql" >/dev/null
sql -f "$root/scripts/p0-billing-notification-lifecycle-native.sql" >/dev/null
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for i in $(seq 1 24); do
 (sql -c "select fee_cents from public.reserve_platform_fee('a0000000-0000-4000-8000-000000000603',(select cycle_starts_at from public.pricing_billing_cycle_bounds((select billing_anchor_at from public.business_pricing_profiles where business_id='a0000000-0000-4000-8000-000000000603'),now())),(select cycle_ends_at from public.pricing_billing_cycle_bounds((select billing_anchor_at from public.business_pricing_profiles where business_id='a0000000-0000-4000-8000-000000000603'),now())),'race-$i',20000,now()+interval '1 hour')" >"$tmp/$i" ) &
done
wait
[[ "$(sql -c "select sum(reserved_fee_cents) from public.platform_fee_reservations where business_id='a0000000-0000-4000-8000-000000000603'")" == 9900 ]]
[[ "$(sql -c "select count(*) from public.platform_fee_reservations where business_id='a0000000-0000-4000-8000-000000000603'")" == 24 ]]
echo "Native cumulative assertions: $(sql -c 'select count(*) from p0_access_test.assertions'); 24 independent fee reservations capped at 9900 cents."
# Independent workers must never claim the same notification.
sql -c "update public.platform_billing_notifications set status='canceled',claim_token=null where status in ('pending','sending')" >/dev/null
sql -c "select public.p0_queue_billing_notice('a0000000-0000-4000-8000-000000000702','race-notice-'||i,'payment_succeeded','customer',now()) from generate_series(1,12) i; select public.p0_project_billing_notice_intents()" >/dev/null
for i in $(seq 1 12); do
 (sql -c "select id from public.p0_claim_billing_notices(now()-interval '1 day',1)" >"$tmp/notice-$i") &
done
wait
[[ "$(cat "$tmp"/notice-* | sort -u | wc -l | tr -d ' ')" == 12 ]]
[[ "$(sql -c "select count(*) from public.platform_billing_notifications where event_key like 'race-notice-%' and status='sending' and attempts=1")" == 12 ]]
for i in $(seq 1 12); do
 (sql -c "select public.p0_record_billing_delivery_event('race-delivery','email_race','email.delivered',now())" >/dev/null) &
done
wait
[[ "$(sql -c "select count(*) from public.platform_billing_delivery_events where provider_event_id='race-delivery'")" == 1 ]]
echo "Billing notification native assertions: $(sql -c 'select count(*) from p0_notice_test.assertions'); 12 independent claims and duplicate delivery events passed."
