import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("mobile job details remain compatible with the distributed build",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",import.meta.url),"utf8");
 const screen=readFileSync(new URL("../apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx",import.meta.url),"utf8");
 assert.doesNotMatch(route,/booking_amendment_fulfillment_revisions/);assert.doesNotMatch(route,/fulfillment:\{setupInstructions,rentalEquipment\}/);assert.doesNotMatch(screen,/data\.fulfillment/);
});
