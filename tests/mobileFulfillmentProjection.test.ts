import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("mobile job details remain compatible with the distributed build",()=>{
 const route=readFileSync("app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts","utf8");
 const screen=readFileSync("apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx","utf8");
 assert.doesNotMatch(route,/booking_amendment_fulfillment_revisions/);assert.doesNotMatch(route,/fulfillment:\{setupInstructions,rentalEquipment\}/);assert.doesNotMatch(screen,/data\.fulfillment/);
});
test("general messaging is restricted and assigned jobs use a separate guarded route",()=>{
 const read=(path:string)=>readFileSync(path,"utf8");
 const migration=read("supabase/migrations/20261221235928_jira173_customer_messaging_access_control.sql");
 const screen=read("apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx");
 const job=read("app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/customer-message/route.ts");
 assert.match(migration,/as restrictive for all/);assert.match(migration,/can_access_customer_messaging/);
 assert.match(screen,/job-message/);assert.match(job,/await requireAssignedJobCustomer/);
});
