# Runs only against the disposable database initialized by the parent harness.
# Match the Supabase service role for direct reads of RLS-protected state.
sql -qc "alter role service_role bypassrls"
sql -qc "update rental_bundles set status='published' where id='$pkg_id'"
accepted_request(){
 local key="$1" day="$2" deposit="$3" balance="$4"
 local tax_share=$(((deposit * 3050 + 16775) / 33550))
 printf "set role service_role; select booking_id||':'||status from accept_mixed_checkout_quote('%s','83000000-0000-4000-8000-%012d','{\"rentalDate\":\"%s\",\"rentalEndDate\":\"%s\",\"startTime\":\"09:00\",\"endTime\":\"17:00\",\"firstName\":\"Fixture\",\"lastName\":\"Customer\",\"email\":\"mixed@example.test\",\"phone\":\"5551234567\",\"address\":\"1 Main\",\"city\":\"Mesa\",\"zipCode\":\"85201\"}','{\"businessId\":\"%s\",\"currency\":\"USD\",\"schedule\":{\"eventDate\":\"%s\",\"pickupDate\":\"%s\",\"eventStartTime\":\"09:00\",\"pickupTime\":\"17:00\"},\"lines\":[{\"kind\":\"rental\",\"id\":\"%s\",\"quantity\":1,\"unitPriceCents\":19500},{\"kind\":\"rental\",\"id\":\"%s\",\"quantity\":2,\"unitPriceCents\":1000},{\"kind\":\"package\",\"id\":\"%s\",\"quantity\":1,\"unitPriceCents\":9000,\"revision\":\"%s\"}],\"subtotalCents\":30500,\"discountCents\":0,\"deliveryFeeCents\":0,\"taxCents\":3050,\"totalCents\":33550,\"depositCents\":%s,\"remainingBalanceCents\":%s,\"snapshot\":{\"settings\":{\"displayMode\":\"exclusive\"},\"lines\":[{\"taxCents\":3050}]},\"paymentAllocation\":{\"flow\":\"public_rental_checkout\",\"currency\":\"USD\",\"expectedPaymentCents\":%s,\"taxSplitStatus\":\"available\",\"eligibleTaxCents\":%s,\"eligibleChargeCents\":%s}}','acct_fixture');" "$tenant" "$key" "$day" "$day" "$tenant" "$day" "$day" "$house_id" "$table_id" "$pkg_id" "$revision" "$deposit" "$balance" "$deposit" "$tax_share" "$((deposit-tax_share))"
}
payment_request="$(accepted_request 1 2033-06-24 8388 25162)"
sql -qc "set application_name='mixed_payment_fixture'; begin; $payment_request select pg_sleep(2); commit" >"$root/mixed-payment.log" 2>&1 &
payment_worker=$!
ready=0
for attempt in $(seq 1 70); do
 if [[ "$(q "select count(*) from pg_stat_activity where application_name='mixed_payment_fixture' and wait_event='PgSleep'")" == 1 ]];then ready=1;break;fi
done
eq "$ready" 1 'first connection holds the accepted checkout transaction'
payment_receipt="$(q "$payment_request")"
wait "$payment_worker"
payment_booking="${payment_receipt%:*}"
eq "${payment_receipt#*:}" ready 'percentage checkout ready'
eq "$(q "$payment_request")" "$payment_receipt" 'same accepted quote replay'
with_tax_timestamp="$(printf '%s' "$payment_request" | sed 's/"snapshot":{/"snapshot":{"calculatedAt":"2032-01-01T00:00:00Z",/')"
eq "$(q "$with_tax_timestamp")" "$payment_receipt" 'provider timestamp changes preserve replay identity'
eq "$(q "select accepted_quote#>>'{paymentAllocation,eligibleTaxCents}' from mixed_checkout_payment_state where booking_id='$payment_booking'")" 763 'accepted allocation preserves deposit tax'

eq "$(q "select count(*) from mixed_checkout_payment_state where request_id='83000000-0000-4000-8000-000000000001'")" 1 'single attempt across independent connections'
eq "$(q "select concat_ws(':',subtotal_cents,tax_cents,total_cents,deposit_cents,balance_due_cents,status) from bookings where id='$payment_booking'")" 30500:3050:33550:8388:25162:pending_payment 'persisted booking and deposit'
reject_mixed "$(accepted_request 1 2033-06-24 33550 0)" 'different accepted quote'
reject_mixed "${payment_request/service_role/authenticated}" 'permission denied'
eq "$(q "$(accepted_request 2 2033-06-26 33550 0)" | cut -d: -f2)" ready 'full payment'
eq "$(q "$(accepted_request 3 2033-06-28 0 33550)" | cut -d: -f2)" invoice_later 'invoice later'
prior="$(q 'select count(*) from bookings')"
sql -qc "alter table mixed_checkout_payment_state add constraint payment_fixture_failure check(request_id<>'83000000-0000-4000-8000-000000000004')"
reject_mixed "$(accepted_request 4 2033-06-30 8388 25162)" payment_fixture_failure
eq "$(q 'select count(*) from bookings')" "$prior" 'state insert failure rolls back booking'
eq "$(q "select count(*) from mixed_package_reservation_requests where request_id='83000000-0000-4000-8000-000000000004'")" 0 'retry receipt rolled back'
freeze="select (freeze_mixed_checkout_session('$tenant','$payment_booking',jsonb_build_object('line_items','[{\"quantity\":1,\"price_data\":{\"currency\":\"usd\",\"unit_amount\":8388}}]'::jsonb,'metadata',jsonb_build_object('mixed_booking_id',booking_id,'business_id',business_id,'mixed_quote_fingerprint',quote_fingerprint)))).status from mixed_checkout_payment_state where booking_id='$payment_booking'"
eq "$(q "set role service_role; $freeze")" submitted 'freeze provider parameters'
eq "$(q "set role service_role; $freeze")" submitted 'repeat freeze preserves parameters'
attach="set role service_role; select attach_mixed_checkout_session('$tenant','$payment_booking','cs_fixture','paid_review')"
q "$attach" >/dev/null
q "$attach" >/dev/null
reject_mixed "${attach/cs_fixture/cs_other}" 'does not match'
eq "$(q "select status from mixed_checkout_payment_state where booking_id='$payment_booking'")" paid_review 'verified event replay is idempotent'
eq "$(q "select status from bookings where id='$payment_booking'")" pending_payment 'paid review does not confirm independently'
echo 'Mixed checkout payment PostgreSQL fixture passed.'
