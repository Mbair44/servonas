import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),"utf8");
const sql=read("../supabase/migrations/20261228052316_revive_expired_assisted_booking.sql");
const actions=read("../app/app/[businessSlug]/jobs/[jobId]/manageBookingActions.ts");
const page=read("../app/app/[businessSlug]/jobs/[jobId]/page.tsx");

test("revival keeps the original token and never unrevokes disabled links",()=>{
 assert.match(sql,/update public\.booking_manage_tokens set expires_at=deadline/);
 assert.match(sql,/revoked_at is null and expires_at is not null/);
 assert.doesNotMatch(sql,/set token_hash|insert into public\.booking_manage_tokens|set revoked_at=null/);
});

test("revival checks payment, inventory and discount before restoring the hold",()=>{
 assert.match(sql,/for update/);
 assert.match(sql,/coalesce\(b.amount_paid_cents,0\)<>0/);
 assert.match(sql,/completed_job_payment_operations/);
 assert.match(sql,/pg_advisory_xact_lock\(hashtextextended\(r.resource_inventory_item_id::text,0\)\)/);
 assert.match(sql,/reserved\+r.quantity>/);
 assert.match(sql,/reserve_discount_redemption/);
 assert.match(sql,/status='pending_payment',payment_request_expires_at=deadline/);
 assert.match(sql,/interval '24 hours'/);
});

test("only authorized staff can invoke revival and checkout is verified first",()=>{
 assert.match(sql,/revoke all on function public\.revive_expired_assisted_booking/);
 assert.match(sql,/grant execute on function public\.revive_expired_assisted_booking\(uuid,uuid,uuid\) to service_role/);
 const action=actions.slice(actions.indexOf("export async function reviveExpiredBooking"));
 assert.ok(action.includes("requireFinancialWorkspace(slug)"));
 assert.match(actions,/session.status!=="expired"/);
 assert.ok(action.indexOf("verifyExpiredBookingCheckout")<action.indexOf('rpc("revive_expired_assisted_booking"'));
 assert.match(page,/financialAccess&&\["expired","pending_payment"\].includes\(deliveryBooking.status\)&&<BookingHoldControls/);
 const controls=read("../components/BookingHoldControls.tsx");
 assert.match(controls,/extendBookingHold/);
 assert.ok(actions.indexOf("verifyExpiredBookingCheckout(db,business.id,b)")<actions.indexOf('rpc("extend_assisted_booking_hold"'));
});
