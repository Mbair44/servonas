import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
test("mobile timekeeping is authenticated, employee-scoped and read-only",()=>{const route=readFileSync("app/api/v1/mobile/businesses/[businessId]/timekeeping/route.ts","utf8");assert.match(route,/createMobileAuthorizationContext/);assert.match(route,/requireMobileWorkspace/);assert.match(route,/auth_user_id/);assert.match(route,/employee_id/);assert.match(route,/business_id/);assert.match(route,/allocateShift/);assert.doesNotMatch(route,/\.insert\(|\.update\(|\.rpc\(/);});
test("mobile clock endpoints delegate to the authenticated location-aware punch handler",()=>{
 const handler=readFileSync("lib/mobilePunch.ts","utf8");
 assert.match(handler,/createMobileAuthorizationContext/);
 assert.match(handler,/requireMobileWorkspace/);
 assert.match(handler,/auth_user_id/);
 assert.match(handler,/timekeeping_punch_with_location/);
 assert.match(handler,/p_client_request_id:parsed.data.requestId/);
 for(const kind of ["in","out"]){
   const route=readFileSync(`app/api/v1/mobile/businesses/[businessId]/timekeeping/clock-${kind}/route.ts`,"utf8");
   assert.match(route,new RegExp(`recordMobilePunch\\(request,businessId,"${kind}"\\)`));
 }
});
test("mobile break endpoints use authenticated shared break RPCs",()=>{for(const file of ["start-break","end-break"]){const route=readFileSync(`app/api/v1/mobile/businesses/[businessId]/timekeeping/${file}/route.ts`,"utf8");assert.match(route,/timekeeping_break/);assert.match(route,/auth_user_id/);assert.match(route,/requestId/);assert.match(route,/requireMobileWorkspace/);}});
