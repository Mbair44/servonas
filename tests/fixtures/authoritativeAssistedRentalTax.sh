tax_lines='[{"id":"10000000-0000-0000-0000-000000000001","amountCents":9000,"discountCents":1000,"taxCents":720,"taxableBasisCents":9000},{"id":"delivery","amountCents":500,"discountCents":0,"taxCents":40,"taxableBasisCents":500}]'
tax_snapshot="{\"settings\":{\"displayMode\":\"inclusive\"},\"lines\":$tax_lines}"
mobile_tax_items='[{"inventoryItemId":"10000000-0000-0000-0000-000000000001","quantity":1,"unitPriceCents":10000}]'
mobile_tax_quote="$(quote inclusive 2031-07-01 2031-07-01 '')"
mobile_tax_booking="$(q "set role service_role; select booking_id from create_assisted_rental_booking_v2('$tenant','50000000-0000-0000-0000-000000000081','$mobile_tax_items','$mobile_tax_quote'::jsonb||jsonb_build_object('taxSnapshot','$tax_snapshot'::jsonb,'totalCents',9500,'taxableSubtotalCents',9500))")"
eq "$(q "select concat_ws(':',total_cents,tax_cents,taxable_subtotal_cents,deposit_cents,balance_due_cents,tax_snapshot#>>'{settings,displayMode}') from bookings where id='$mobile_tax_booking'")" '9500:760:9500:3000:6500:inclusive' 'V2 inclusive tax reconciles with booking totals'
eq "$(q "select concat_ws(':',unit_price_cents,tax_snapshot->>'taxCents') from booking_items where booking_id='$mobile_tax_booking'")" '10000:720' 'V2 persists the accepted line price and tax together'

web_tax_items='[{"inventoryItemId":"10000000-0000-0000-0000-000000000001","quantity":1,"unitPriceCents":10000}]'
web_tax_details='{"rentalDate":"2031-07-05","firstName":"Ada","lastName":"Lovelace","email":"ada@example.test","phone":"5551234567","address":"1 Test Way","city":"Mesa","zip":"85201","discount":1000,"delivery":500,"tax":760,"deposit":3000,"taxableSubtotalCents":9500,"quoteFingerprint":"web-tax"}'
web_tax_booking="$(q "set role service_role; select booking_id from create_assisted_rental_booking('$tenant','50000000-0000-0000-0000-000000000082','$web_tax_items','$web_tax_details'::jsonb||jsonb_build_object('taxSnapshot','$tax_snapshot'::jsonb))")"
eq "$(q "select concat_ws(':',total_cents,tax_cents,taxable_subtotal_cents,deposit_cents,balance_due_cents,tax_snapshot#>>'{settings,displayMode}') from bookings where id='$web_tax_booking'")" '9500:760:9500:3000:6500:inclusive' 'web inclusive tax reconciles with booking totals'
eq "$(q "select tax_snapshot->>'taxCents' from booking_items where booking_id='$web_tax_booking'")" '720' 'web persists rental line tax'
eq "$(q "set role service_role; select booking_id from create_assisted_rental_booking('$tenant','50000000-0000-0000-0000-000000000082','$web_tax_items','$web_tax_details'::jsonb||jsonb_build_object('taxSnapshot','$tax_snapshot'::jsonb||'{\"calculationId\":\"new\"}'::jsonb))")" "$web_tax_booking" 'web accepts same reviewed quote with a fresh provider calculation'
