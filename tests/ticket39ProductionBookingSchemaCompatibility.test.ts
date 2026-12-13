import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const rentalDate=readFileSync("supabase/migrations/20261209001003_ticket39_allocator_rental_date.sql","utf8");
const identity=readFileSync("supabase/migrations/20261209001004_ticket39_allocator_booking_identity.sql","utf8");

test("ticket39 allocator migrations preserve the production bookings contract",()=>{
 assert.doesNotMatch(rentalDate,/insert into public\.bookings/);
 assert.doesNotMatch(identity,/insert into public\.bookings/);
 assert.doesNotMatch(identity,/new_insert constant/);
 assert.match(rentalDate,/rental_starts_at/);
 assert.match(rentalDate,/delivery_address/);
 assert.match(identity,/customer_id/);
 assert.match(identity,/delivery_city/);
 assert.match(identity,/delivery_zip/);
});
