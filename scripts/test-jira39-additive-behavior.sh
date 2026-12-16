#!/usr/bin/env bash
set -Eeuo pipefail
: "${DB_URL:?DB_URL must point to the disposable Jira #39 Supabase test database}"
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/scripts/test-jira39-additive-behavior.sql"

bundle_call(){
  local key="$1" date="$2"
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At <<SQL
set request.jwt.claim.role='service_role';
set role service_role;
select booking_id::text from public.create_assisted_bundle_booking_v1(
 '39a00000-0000-4000-8000-000000000001','$key'::uuid,
 '[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitPriceCents":1500},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24,"unitPriceCents":125}]'::jsonb,
 jsonb_build_object('rentalDate','$date','schedule',jsonb_build_object('eventDate','$date','pickupDate','$date','eventStartTime','09:00','pickupTime','17:00'),'firstName','CI','lastName','Concurrent','email','ticket39-concurrent@example.test','phone','6025550188','address','102 Test Way','city','Phoenix','zip','85001','subtotal',9000,'discount',0,'delivery',0,'tax',0,'deposit',4500,'taxSnapshot','{}'::jsonb,'setupService','{}'::jsonb,'staffAddons','[]'::jsonb),
 '39f00000-0000-4000-8000-000000000001',
 '[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","lineTotalCents":6000},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","lineTotalCents":3000}]'::jsonb,
 '{"id":"39f00000-0000-4000-8000-000000000001","name":"Seating for 24"}'::jsonb,
 '{"source":"ci_concurrency"}'::jsonb,9000,0,0,9000
);
SQL
}
proposal_call(){
 local key="$1"
 psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At <<SQL
set request.jwt.claim.role='service_role';
set role service_role;
select amendment_id::text||':'||revision_id::text from public.create_ticket39_setup_amendment_proposal(
 '39a00000-0000-4000-8000-000000000001',(select id from public.bookings where assisted_request_key='39000000-0000-4000-8000-000000000001'),'39000000-0000-4000-8000-000000000099','$key',
 (select updated_at::text from public.bookings where assisted_request_key='39000000-0000-4000-8000-000000000001'),
 '{"kind":"setup_change","selectedSetupProductIds":[]}'::jsonb,
 '{"selected":true,"feeCents":2400}'::jsonb,
 '{"selected":false,"feeCents":0,"minimumChargeAdjustmentCents":0}'::jsonb,
 '{"total_cents":13400,"amount_paid_cents":0}'::jsonb,
 '{"total_cents":11000,"balance_due_cents":11000,"refund_cents":0}'::jsonb,
 '{}'::jsonb,repeat('6',64)
);
SQL
}

same_key='39000000-0000-4000-8000-000000000010'
concurrent_date='2027-01-13'
bundle_call "$same_key" "$concurrent_date" > /tmp/ticket39-same-a.out & same_a=$!
bundle_call "$same_key" "$concurrent_date" > /tmp/ticket39-same-b.out & same_b=$!
wait "$same_a"; wait "$same_b"
if [[ "$(cat /tmp/ticket39-same-a.out)" != "$(cat /tmp/ticket39-same-b.out)" ]]; then echo "identical concurrent request returned different bookings" >&2; exit 1; fi
count="$(psql "$DB_URL" -X -Atc "select count(*) from public.bookings where assisted_request_key='$same_key'")"
[[ "$count" == 1 ]] || { echo "identical concurrent requests created $count bookings" >&2; exit 1; }

# Two sessions each need all four tables; exactly four are available, so one must lose.
# Keep this date beyond the allocator's one-hour buffer after the Jan 13 booking.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "update public.inventory_items set stock_quantity=4 where id='39e00000-0000-4000-8000-000000000001'" >/dev/null
compete_date='2027-01-16'
bundle_call '39000000-0000-4000-8000-000000000011' "$compete_date" >/tmp/ticket39-stock-a.out 2>&1 & stock_a=$!
bundle_call '39000000-0000-4000-8000-000000000012' "$compete_date" >/tmp/ticket39-stock-b.out 2>&1 & stock_b=$!
set +e
wait "$stock_a"; rc_a=$?
wait "$stock_b"; rc_b=$?
set -e
if ! { [[ $rc_a -eq 0 && $rc_b -ne 0 ]] || [[ $rc_a -ne 0 && $rc_b -eq 0 ]]; }; then
  echo "inventory competition expected one success and one rejection (statuses $rc_a/$rc_b)" >&2
  cat /tmp/ticket39-stock-a.out /tmp/ticket39-stock-b.out >&2
  exit 1
fi
winner_count="$(psql "$DB_URL" -X -Atc "select count(*) from public.bookings where assisted_request_key in ('39000000-0000-4000-8000-000000000011','39000000-0000-4000-8000-000000000012')")"
[[ "$winner_count" == 1 ]] || { echo "inventory competition persisted $winner_count bookings" >&2; exit 1; }
# The following unpaid-booking rehearsal uses the same synthetic tables on
# adjacent rental dates. Restore the seed capacity after proving the race.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "update public.inventory_items set stock_quantity=100 where id='39e00000-0000-4000-8000-000000000001'" >/dev/null

# Concurrent identical setup proposal writes must resolve to one parent, revision, and snapshot.
proposal_call 'ticket39-setup-concurrent-0001' >/tmp/ticket39-proposal-a.out & proposal_a=$!
proposal_call 'ticket39-setup-concurrent-0001' >/tmp/ticket39-proposal-b.out & proposal_b=$!
wait "$proposal_a"; wait "$proposal_b"
if [[ "$(cat /tmp/ticket39-proposal-a.out)" != "$(cat /tmp/ticket39-proposal-b.out)" ]]; then echo "concurrent proposal retry returned different identities" >&2; exit 1; fi
primary_booking="$(psql "$DB_URL" -X -Atc "select id from public.bookings where assisted_request_key='39000000-0000-4000-8000-000000000001'")"
proposal_count="$(psql "$DB_URL" -X -Atc "select count(*) from public.booking_amendments where booking_id='$primary_booking' and idempotency_key='ticket39-setup-concurrent-0001'")"
revision_count="$(psql "$DB_URL" -X -Atc "select count(*) from public.booking_amendment_revisions r join public.booking_amendments a on a.id=r.amendment_id where a.booking_id='$primary_booking' and a.idempotency_key='ticket39-setup-concurrent-0001'")"
snapshot_count="$(psql "$DB_URL" -X -Atc "select count(*) from public.booking_amendment_financial_snapshots s join public.booking_amendments a on a.id=s.amendment_id where a.booking_id='$primary_booking' and a.idempotency_key='ticket39-setup-concurrent-0001'")"
[[ "$proposal_count:$revision_count:$snapshot_count" == '1:1:1' ]] || { echo "concurrent proposal persistence counts were $proposal_count:$revision_count:$snapshot_count" >&2; exit 1; }
echo "Jira #39 additive PostgreSQL behavior assertions passed."
