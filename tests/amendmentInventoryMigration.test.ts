import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("amendment inventory validation reuses reservation resource locks",()=>{
 const sql=readFileSync(new URL("../supabase/migrations/20261210000900_ticket39_amendment_inventory_revalidation.sql",import.meta.url),"utf8");
 assert.match(sql,/booking_inventory_reservations/);
 assert.match(sql,/pg_advisory_xact_lock\(hashtextextended\(reservation_row\.resource_inventory_item_id::text,0\)\)/);
 assert.match(sql,/for update/);
 assert.match(sql,/inventoryDelta/);
 assert.match(sql,/Amendment inventory is no longer available/);
 assert.match(sql,/booking_amendment_inventory_revalidation/);
});
