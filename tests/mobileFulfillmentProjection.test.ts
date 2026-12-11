import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("mobile job details expose only applied fulfillment instructions",()=>{
 const route=readFileSync(new URL("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts",import.meta.url),"utf8");
 const screen=readFileSync(new URL("../apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx",import.meta.url),"utf8");
 assert.match(route,/status==="applied"/);assert.match(route,/fulfillment/);assert.match(screen,/Purchased setup/);assert.match(screen,/Rental-only equipment/);
});
