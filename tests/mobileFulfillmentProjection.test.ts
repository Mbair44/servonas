import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("mobile job details remain compatible with the distributed build",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",import.meta.url),"utf8");
 const screen=readFileSync(new URL("../apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx",import.meta.url),"utf8");
 assert.doesNotMatch(route,/booking_amendment_fulfillment_revisions/);assert.doesNotMatch(route,/fulfillment/);assert.doesNotMatch(screen,/data\.fulfillment/);
});
test("mobile technicians can read all jobs while actions remain assignment-scoped",()=>{
 const list=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/route.ts",import.meta.url),"utf8");
 const detail=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",import.meta.url),"utf8");
 const migration=readFileSync(new URL("../supabase/migrations/20261212000100_allow_mobile_technicians_all_job_reads.sql",import.meta.url),"utf8");
 assert.match(list,/workspace\.technicianEligible\?"all"/);assert.match(detail,/assignment=await requireMobileJobAssignment/);assert.match(migration,/is_active_business_technician/);assert.match(migration,/office and mobile technicians view jobs/);
});
