# Run from the disposable reservation harness.
table_id=82000000-0000-4000-8000-000000000001
chair_id=82000000-0000-4000-8000-000000000002
house_id=82000000-0000-4000-8000-000000000003
pkg_id=82000000-0000-4000-8000-000000000004
group_id=82000000-0000-4000-8000-000000000005
sql -qc "insert into inventory_items(id,business_id,name,daily_price_cents,stock_quantity) values
 ('$table_id','$tenant','Table',1000,6),('$chair_id','$tenant','Chair',250,24),('$house_id','$tenant','Castle',19500,1);
 insert into rental_listing_inventory_requirements values('$table_id','$table_id',1),('$chair_id','$chair_id',1),('$house_id','$house_id',1);
 insert into rental_bundles(id,business_id,name,slug,status,weekday_price_cents,weekend_price_cents) values('$pkg_id','$tenant','Seating for 24','seating-test','published',9000,9000);
 insert into rental_bundle_groups(id,bundle_id,business_id,name,selection_mode,min_selections,max_selections) values('$group_id','$pkg_id','$tenant','Seating','fixed',2,2);
 insert into rental_bundle_group_items(group_id,business_id,inventory_item_id,quantity) values('$group_id','$tenant','$table_id',4),('$group_id','$tenant','$chair_id',24)"
revision="$(q "select updated_at from rental_bundles where id='$pkg_id'")"
direct="$(printf '[{"inventoryItemId":"%s","quantity":1,"unitPriceCents":19500},{"inventoryItemId":"%s","quantity":2,"unitPriceCents":1000}]' "$house_id" "$table_id")"
packages="$(printf '[{"id":"%s","quantity":1,"revision":"%s","unitPriceCents":9000}]' "$pkg_id" "$revision")"
request_mixed(){
 local key="$1" day="$2" package_json="${3:-$packages}"
 printf "set role service_role; select booking_id from reserve_mixed_package_booking('%s','82000000-0000-4000-8000-%012d','{\"rentalDate\":\"%s\",\"rentalEndDate\":\"%s\",\"startTime\":\"09:00\",\"endTime\":\"17:00\",\"firstName\":\"Fixture\",\"lastName\":\"Customer\",\"email\":\"mixed@example.test\",\"phone\":\"5551234567\",\"address\":\"1 Main\",\"city\":\"Mesa\",\"zipCode\":\"85201\"}','%s','%s');" "$tenant" "$key" "$day" "$day" "$direct" "$package_json"
}
reject_mixed(){
 local result
 if result="$(q "$1" 2>&1)" || [[ "$result" != *"$2"* ]];then
  printf 'Expected %s, received %s\n' "$2" "$result" >&2
  exit 1
 fi
}
first="$(request_mixed 1 2033-06-11)"
booking="$(q "$first")"
eq "$(q "$first")" "$booking" 'mixed request replays original reservation'
eq "$(q "select subtotal_cents||':'||status from bookings where id='$booking'")" '30500:pending_payment' 'package charged once and remains unpaid'
eq "$(q "select quantity from booking_inventory_reservations where booking_id='$booking' and resource_inventory_item_id='$table_id'")" 6 'direct and package tables share one allocation'
eq "$(q "select quantity from booking_inventory_reservations where booking_id='$booking' and resource_inventory_item_id='$chair_id'")" 24 'chairs reserved atomically'
eq "$(q "select bundle_snapshot#>>'{packages,0,name}' from booking_bundle_selections where booking_id='$booking'")" 'Seating for 24' 'package name is captured'
reject_mixed "$(request_mixed 1 2033-06-13)" 'different booking'
reject_mixed "$(request_mixed 2 2033-06-11)" 'already reserved'
reject_mixed "$(request_mixed 3 2033-06-13 "${packages/9000/1}")" 'package price'
reject_mixed "${first/service_role/authenticated}" 'permission denied'
reject_mixed "${first/$tenant/00000000-0000-0000-0000-000000000002}" 'package changed'
sql -qc "update bookings set status='cancelled' where id='$booking'"
q "$(request_mixed 4 2033-06-11)" >/dev/null
sql -qc "insert into blocked_dates values('$chair_id','2033-06-15')"
reject_mixed "$(request_mixed 5 2033-06-15)" 'blocked'

# Separate psql sessions compete for the last chairs.
sql -qc "set application_name='mixed_fixture_winner'; begin; $(request_mixed 6 2033-06-18) select pg_sleep(1.5); commit" >"$root/mixed-race.log" 2>&1 &
worker=$!
ready=0
for attempt in $(seq 1 50); do
 if [[ "$(q "select count(*) from pg_stat_activity where application_name='mixed_fixture_winner' and wait_event='PgSleep'")" == 1 ]];then ready=1;break;fi
done
eq "$ready" 1 'first mixed connection owns the resource locks'
reject_mixed "$(request_mixed 7 2033-06-18)" 'already reserved'
wait "$worker"
eq "$(q "select count(*) from mixed_package_reservation_requests where request_id::text in ('82000000-0000-4000-8000-000000000006','82000000-0000-4000-8000-000000000007')")" 1 'one concurrent reservation persisted'
amendment=82000000-0000-4000-8000-000000000030
sql -qc "insert into booking_amendments(id,business_id,booking_id,status,expires_at) values('$amendment','$tenant','$booking','pending_payment',now()+interval '10 minutes');
 insert into booking_amendment_inventory_holds(amendment_id,business_id,resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at)
 values('$amendment','$tenant','$chair_id',1,'2033-06-20 08:00-07','2033-06-20 10:00-07')"
prior="$(q 'select count(*) from bookings')"
reject_mixed "$(request_mixed 9 2033-06-20)" 'temporarily held'
eq "$(q 'select count(*) from bookings')" "$prior" 'hold-trigger failure rolls back booking and equipment writes'
sql -qc "update booking_amendments set expires_at=now()-interval '1 minute' where id='$amendment'"
q "$(request_mixed 9 2033-06-20)" >/dev/null
sql -qc "update rental_bundles set status='archived' where id='$pkg_id'"
reject_mixed "$(request_mixed 8 2033-06-22)" 'package changed'
eq "$(q "select bundle_snapshot#>>'{packages,0,unitPriceCents}' from booking_bundle_selections where booking_id='$booking'")" 9000 'history remains immutable'
echo 'Mixed package reservation PostgreSQL fixture passed.'
