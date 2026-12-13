# Seed two distinct customer-facing listings that share the same physical table pool.
alias_id=84000000-0000-4000-8000-000000000001
small_pkg=84000000-0000-4000-8000-000000000002
small_group=84000000-0000-4000-8000-000000000003
sql -qc "update inventory_items set stock_quantity=10 where id='$table_id';
 update inventory_items set stock_quantity=60 where id='$chair_id';
 insert into inventory_items(id,business_id,name,daily_price_cents,stock_quantity) values ('$alias_id','$tenant','Two-table set',19500,5);
 insert into rental_listing_inventory_requirements values ('$alias_id','$table_id',2);
 insert into rental_bundles(id,business_id,name,slug,status,weekday_price_cents,weekend_price_cents)
 values ('$small_pkg','$tenant','Seating for 12','seating-for-12-test','published',4500,4500);
 insert into rental_bundle_groups(id,bundle_id,business_id,name,selection_mode,min_selections,max_selections)
 values ('$small_group','$small_pkg','$tenant','Seating','fixed',2,2);
 insert into rental_bundle_group_items(group_id,business_id,inventory_item_id,quantity)
 values ('$small_group','$tenant','$table_id',2),('$small_group','$tenant','$chair_id',12)"
small_revision="$(q "select updated_at from rental_bundles where id='$small_pkg'")"
small="$(printf '{"id":"%s","quantity":1,"revision":"%s","unitPriceCents":4500}' "$small_pkg" "$small_revision")"
two_tables="$(printf '[{"inventoryItemId":"%s","quantity":2,"unitPriceCents":1000}]' "$table_id")"
direct="$(printf '[{"inventoryItemId":"%s","quantity":2,"unitPriceCents":1000},{"inventoryItemId":"%s","quantity":6,"unitPriceCents":250}]' "$table_id" "$chair_id")"
demand(){
 q "select coalesce(sum(quantity) filter(where resource_inventory_item_id='$table_id'),0)||':'||coalesce(sum(quantity) filter(where resource_inventory_item_id='$chair_id'),0) from booking_inventory_reservations where booking_id='$1'"
}
sale="$(q "$(request_mixed 41 2033-07-02)")"
eq "$(demand "$sale")" 6:30 'package plus individual equipment'
direct='[]'
multi="$(q "$(request_mixed 42 2033-07-05 "[${packages:1:${#packages}-2},$small]")")"
eq "$(demand "$multi")" 6:36 'two packages share the same equipment'
direct="$two_tables"
triple="$(q "$(request_mixed 43 2033-07-08 "[${small/\"quantity\":1/\"quantity\":3}]")")"
eq "$(demand "$triple")" 8:36 'package quantity multiplies component quantities'
direct="$(printf '[{"inventoryItemId":"%s","quantity":2,"unitPriceCents":1000},{"inventoryItemId":"%s","quantity":2,"unitPriceCents":19500}]' "$table_id" "$alias_id")"
shared="$(request_mixed 44 2033-07-11)"
shared_booking="$(q "$shared")"
eq "$(demand "$shared_booking")" 10:24 'distinct listings and 2x mapping exactly exhaust tables'
eq "$(q "$shared")" "$shared_booking" 'mixed request replays under shared allocation'
eq "$(q "select quantity from booking_inventory_reservations where booking_id='$shared_booking' and listing_inventory_item_id='$alias_id'")" 4 'listing-level multiplier snapshot'
eq "$(q "select selection_snapshot#>>'{direct,0,inventoryItemId}' from booking_bundle_selections where booking_id='$shared_booking'")" "$table_id" 'direct lines retain identity'
eq "$(q "select count(*) from booking_items where booking_id='$shared_booking' and inventory_item_id in ('$alias_id','$table_id')")" 2 'separate booking rows'
prior="$(q 'select count(*) from bookings')"
direct="${direct/\"quantity\":2/\"quantity\":3}"
reject_mixed "$(request_mixed 45 2033-07-14)" 'already reserved'
eq "$(q 'select count(*) from bookings')" "$prior" 'failure on one resource rolls back the booking'
eq "$(q "select count(*) from mixed_package_reservation_requests where request_id='82000000-0000-4000-8000-000000000045'")" 0 'failed reservation leaves no receipt'
direct="$two_tables"
reject_mixed "$(request_mixed 46 2033-07-11)" 'already reserved'
reject_mixed "$(request_mixed 46 2033-07-12)" 'already reserved'
sql -qc "update bookings set status='cancelled' where id='$shared_booking'"
q "$(request_mixed 46 2033-07-12)" >/dev/null

direct="$(printf '[{"inventoryItemId":"%s","quantity":3,"unitPriceCents":19500}]' "$alias_id")"
sql -qc "insert into blocked_dates values('$table_id','2033-07-15')"
reject_mixed "$(request_mixed 47 2033-07-15)" 'blocked'
sql -qc "update booking_amendments set expires_at=now()+interval '10 minutes' where id='$amendment';
 update booking_amendment_inventory_holds set resource_inventory_item_id='$table_id',rental_starts_at='2033-07-18 08:00-07',rental_ends_at='2033-07-18 10:00-07' where amendment_id='$amendment'"
reject_mixed "$(request_mixed 48 2033-07-18)" 'temporarily held'
sql -qc "update booking_amendments set expires_at=now()-interval '1 minute' where id='$amendment'"
q "$(request_mixed 48 2033-07-18)" >/dev/null
bad_tenant="$(request_mixed 49 2033-07-21)"
reject_mixed "${bad_tenant/$tenant/00000000-0000-0000-0000-000000000002}" 'package changed'
reject_mixed "set role service_role; select public.allocate_timed_rental_booking(null,null,null,null,null,null,null,null,null,null,null,null,null,null)" 'permission denied'
sql -qc "insert into rental_listing_inventory_requirements select '$alias_id',i.id,1 from inventory_items i where i.business_id<>'$tenant' limit 1"
reject_mixed "$(request_mixed 49 2033-07-21)" 'Shared equipment is unavailable'
sql -qc "delete from rental_listing_inventory_requirements where listing_inventory_item_id='$alias_id' and resource_inventory_item_id<>'$table_id'"

sql -qc "set application_name='mixed_shared_winner'; begin; $(request_mixed 50 2033-07-24) select pg_sleep(2); commit" >"$root/mixed-shared-race.log" 2>&1 &
shared_worker=$!
ready=0
for attempt in $(seq 1 70); do
 if [[ "$(q "select count(*) from pg_stat_activity where application_name='mixed_shared_winner' and wait_event='PgSleep'")" == 1 ]];then ready=1;break;fi
done
eq "$ready" 1 'shared allocation owns resource locks'
reject_mixed "$(request_mixed 51 2033-07-24)" 'already reserved'
wait "$shared_worker"
eq "$(q "select count(*) from mixed_package_reservation_requests where request_id::text in ('82000000-0000-4000-8000-000000000050','82000000-0000-4000-8000-000000000051')")" 1 'concurrent aliases do not oversell'

accepted_shared="$(accepted_request 6 2033-07-27 8388 25162)"
accepted_shared="${accepted_shared//$house_id/$alias_id}"
receipt="$(q "$accepted_shared")"
shared_payment="${receipt%:*}"
eq "$(demand "$shared_payment")" 8:24 'accepted quote uses aggregate alias demand'
eq "$(q "$accepted_shared")" "$receipt" 'accepted quote and payment state replay'
eq "$(q "select subtotal_cents||':'||tax_cents||':'||deposit_cents from bookings where id='$shared_payment'")" 30500:3050:8388 'operational allocation preserves accepted pricing'
eq "$(q "select status from mixed_checkout_payment_state where booking_id='$payment_booking'")" paid_review 'historical payment state remains intact'
eq "$(q "select bundle_snapshot#>>'{packages,0,components,0,quantity}' from booking_bundle_selections where booking_id='$sale'")" 4 'per-package historical counts stay unscaled'
reject_mixed "set role service_role; select * from create_public_booking_quantities_timed('[{\"inventoryItemId\":\"$table_id\",\"quantity\":1},{\"inventoryItemId\":\"$alias_id\",\"quantity\":1}]','2033-07-30','2033-07-30','Test','Legacy','legacy@example.test','5551234567','09:00','17:00','1 Main','Mesa','85201','')" 'choose either the combo'
eq "$(q "$payment_request")" "$payment_booking:paid_review" 'pre-migration accepted request retains its attempt'
sql -qc "insert into rental_item_pricing_rules(business_id,rental_item_id,rule_type,start_date,end_date,fixed_price_cents)
 values ('$tenant','$alias_id','specific_date','2033-07-30','2033-07-30',18000)"
legacy_booking="$(q "set role service_role; select booking_id from create_public_booking_quantities_timed('[{\"inventoryItemId\":\"$alias_id\",\"quantity\":1}]','2033-07-30','2033-07-30','Test','Legacy','legacy@example.test','5551234567','09:00','17:00','1 Main','Mesa','85201','')")"
eq "$(demand "$legacy_booking")" 2:0 'legacy caller keeps its ordinary single-listing allocation'
eq "$(q "select date_pricing_snapshot->>'dateAdjustedBasePriceCents' from booking_items where booking_id='$legacy_booking'")" 18000 'installed date pricing remains effective'
echo 'Mixed shared-listing PostgreSQL fixture passed.'
