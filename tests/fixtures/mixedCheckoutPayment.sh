# Runs only against the disposable database initialized by the parent harness.
# Match the Supabase service role for direct reads of RLS-protected state.
sql -qc "alter role service_role bypassrls"
sql -qc "update rental_bundles set status='published' where id='$pkg_id'"
accepted_request(){
 local key="$1" day="$2" deposit="$3" balance="$4"
 local tax_share=0
 if [[ "$deposit" == 33550 ]]; then tax_share=3050; fi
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
eq "$(q "select accepted_quote#>>'{paymentAllocation,eligibleTaxCents}' from mixed_checkout_payment_state where booking_id='$payment_booking'")" 0 'percentage deposit excludes tax'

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

# Exercise the exact reported package amounts through the real reservation RPC.
seating_request(){
 local key="$1" day="$2" deposit="$3" tax_share="$4"
 printf "set role service_role; select booking_id||':'||status from accept_mixed_checkout_quote(
 '$tenant','84000000-0000-4000-8000-%012d',
 jsonb_build_object('rentalDate','%s','rentalEndDate','%s','startTime','09:00','endTime','17:00',
 'firstName','Fixture','lastName','Customer','email','seating@example.test','phone','5551234567',
 'address','1 Main','city','Gilbert','zipCode','85234'),
 jsonb_build_object('businessId','$tenant','currency','USD',
 'schedule',jsonb_build_object('eventDate','%s','pickupDate','%s','eventStartTime','09:00','pickupTime','17:00'),
 'lines',jsonb_build_array(jsonb_build_object('kind','package','id','$pkg_id','quantity',1,'unitPriceCents',9000,'revision','$revision')),
 'subtotalCents',9000,'discountCents',0,'deliveryFeeCents',0,'taxCents',747,
 'totalCents',9747,'depositCents',%d,'remainingBalanceCents',9747-%d,
 'snapshot',jsonb_build_object('settings',jsonb_build_object('displayMode','exclusive'),
 'lines',jsonb_build_array(jsonb_build_object('taxCents',747))),
 'paymentAllocation',jsonb_build_object('flow','public_rental_checkout','currency','USD',
 'expectedPaymentCents',%d,'taxSplitStatus','available','eligibleTaxCents',%d,'eligibleChargeCents',%d)),
 'acct_fixture');" "$key" "$day" "$day" "$day" "$day" "$deposit" "$deposit" "$deposit" "$tax_share" "$((deposit-tax_share))"
}
jan_request="$(seating_request 1 2027-01-02 4500 0)"
jan_receipt="$(q "$jan_request")"
eq "${jan_receipt#*:}" ready 'January 2 seating deposit accepted'
eq "$(q "$jan_request")" "$jan_receipt" 'January retry reuses booking'
jan_booking="${jan_receipt%:*}"
eq "$(q "select concat_ws(':',subtotal_cents,tax_cents,delivery_fee_cents,total_cents,deposit_cents,balance_due_cents) from bookings where id='$jan_booking'")" '9000:747:0:9747:4500:5247' 'January canonical amounts'
eq "$(q "select count(*) from mixed_checkout_payment_state where booking_id='$jan_booking'")" 1 'one January payment state'
reject_mixed "$(seating_request 2 2027-02-06 4500 345)" 'amounts do not reconcile'
for day in 06 13 20 27; do
 receipt="$(q "$(seating_request "$((100+10#$day))" "2027-02-$day" 4500 0)")"
 eq "${receipt#*:}" ready "February $day seating deposit"
done
full_receipt="$(q "$(seating_request 200 2027-03-06 9747 747)")"
eq "${full_receipt#*:}" ready 'full payment includes all tax'

# Jira 38 owner-approved amounts through the real guarded reservation RPC.
jira38_pkg=85000000-0000-4000-8000-000000000001
jira38_group=85000000-0000-4000-8000-000000000002
sql -qc "insert into rental_bundles(id,business_id,name,slug,status,weekday_price_cents,weekend_price_cents)
 values('$jira38_pkg','$tenant','Jira 38 fixture','jira38-fixture','published',5000,5000);
 insert into rental_bundle_groups(id,bundle_id,business_id,name,selection_mode,min_selections,max_selections)
 values('$jira38_group','$jira38_pkg','$tenant','Table','fixed',1,1);
 insert into rental_bundle_group_items(group_id,business_id,inventory_item_id,quantity)
 values('$jira38_group','$tenant','$table_id',1)"
jira38_revision="$(q "select updated_at from rental_bundles where id='$jira38_pkg'")"
jira38_request(){
 local key="$1" day="$2" city="$3" fee="$4" total="$5" deposit="$6" balance="$7"
 printf "set role service_role; select booking_id||':'||status from accept_mixed_checkout_quote(
 '$tenant','85000000-0000-4000-8000-%012d',
 jsonb_build_object('rentalDate','%s','rentalEndDate','%s','startTime','09:00','endTime','17:00',
 'firstName','Fixture','lastName','Customer','email','fixture@example.test','phone','5551234567',
 'address','1 Main','city','%s','zipCode','85201'),
 jsonb_build_object('businessId','$tenant','currency','USD',
 'schedule',jsonb_build_object('eventDate','%s','pickupDate','%s','eventStartTime','09:00','pickupTime','17:00'),
 'lines',jsonb_build_array(jsonb_build_object('kind','package','id','$jira38_pkg','quantity',1,'unitPriceCents',5000,'revision','$jira38_revision')),
 'subtotalCents',5000,'discountCents',0,'deliveryFeeCents',%s,'taxCents',415,'totalCents',%s,
 'depositCents',%s,'remainingBalanceCents',%s,
 'snapshot',jsonb_build_object('settings',jsonb_build_object('displayMode','exclusive'),
 'lines',jsonb_build_array(jsonb_build_object('taxCents',415),jsonb_build_object('taxCents',0))),
 'paymentAllocation',jsonb_build_object('flow','public_rental_checkout','currency','USD',
 'expectedPaymentCents',%s,'taxSplitStatus','available','eligibleTaxCents',0,'eligibleChargeCents',%s)),
 'acct_fixture');" "$key" "$day" "$day" "$city" "$day" "$day" "$fee" "$total" "$deposit" "$balance" "$deposit" "$deposit"
}
for spec in '301 2034-05-06 Gilbert 2500 7915 3750 4165' '302 2034-05-07 Chandler 2500 7915 3750 4165' \
            '303 2034-05-08 Mesa 5000 10415 5000 5415' '304 2034-05-09 Queen_Creek 5000 10415 5000 5415'; do
 read -r key day city fee total deposit balance <<<"$spec"
 request="$(jira38_request "$key" "$day" "$city" "$fee" "$total" "$deposit" "$balance")"
 receipt="$(q "$request")"; booking_id="${receipt%:*}"
 eq "${receipt#*:}" ready "Jira 38 $city ready"
 eq "$(q "$request")" "$receipt" "Jira 38 $city replay"
 eq "$(q "select concat_ws(':',subtotal_cents,delivery_fee_cents,tax_cents,total_cents,deposit_cents,balance_due_cents) from bookings where id='$booking_id'")" \
  "5000:$fee:415:$total:$deposit:$balance" "Jira 38 $city financial record"
 eq "$(q "select accepted_quote#>>'{paymentAllocation,eligibleTaxCents}' from mixed_checkout_payment_state where booking_id='$booking_id'")" 0 "Jira 38 $city deposit excludes tax"
done
echo 'Jira 38 financial PostgreSQL fixture passed.'
