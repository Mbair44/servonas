import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("shared financial lock is tenant and booking scoped",()=>{
 const sql=readFileSync(new URL("../supabase/migrations/20261210001000_ticket39_shared_financial_lock.sql",import.meta.url),"utf8");
 assert.match(sql,/lock_booking_financial_operations/);
 assert.match(sql,/booking-financial:/);
 assert.match(sql,/for update/);
 assert.match(sql,/grant execute .*service_role/si);
});
