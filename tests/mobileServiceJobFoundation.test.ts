import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {mobileServiceJobCreateRequestSchema} from "../packages/shared/src/index.ts";
const id="00000000-0000-4000-8000-000000000001",customer="00000000-0000-4000-8000-000000000002";
test("service-job mobile contract is bounded and idempotent",()=>{
 const value={idempotencyKey:id,customerId:customer,title:"Tune-up",subtotalCents:12500};
 assert.equal(mobileServiceJobCreateRequestSchema.safeParse(value).success,true);
 assert.equal(mobileServiceJobCreateRequestSchema.safeParse({...value,subtotalCents:-1}).success,false);
});
test("web and mobile use one creation persistence workflow",async()=>{
 const [action,service,route]=await Promise.all([readFile(new URL("../app/app/[businessSlug]/jobs/actions.ts",import.meta.url),"utf8"),readFile(new URL("../lib/jobs/createServiceJob.ts",import.meta.url),"utf8"),readFile(new URL("../app/api/v1/mobile/businesses/[businessId]/service-jobs/route.ts",import.meta.url),"utf8")]);
 assert.match(action,/createServiceJob\(/);assert.match(action,/export async function prepareJob/);
 for(const marker of ["createMobileAuthorizationContext","requireMobileWorkspace","canManageCustomers","prepareJob","createServiceJob","idempotencyKey"])assert.ok(route.includes(marker),marker);
 for(const marker of ["request_key","set_job_technicians","JobNotificationService.jobBooked","23505"])assert.ok(service.includes(marker),marker);
 assert.match(route,/\.eq\("id",businessId\)/);
});
