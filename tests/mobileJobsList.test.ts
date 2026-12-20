import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("mobile jobs list uses server-side tenant, office, technician, and business-timezone scope", async () => {
  const route = await read("app/api/v1/mobile/businesses/[businessId]/jobs/route.ts");
  assert.match(route, /createMobileAuthorizationContext\(request\)/);
  assert.match(route, /requireMobileWorkspace\(context,businessId\)/);
  assert.match(route, /if\(scope==="assigned"\)/);
  assert.match(route, /if\(!technician\)throw new MobileApiError\("FORBIDDEN","Technician access is required for assigned jobs\.",403\)/);
  assert.match(route, /requireOffice\(workspace\)/);
  assert.match(route, /job_assignments!inner/);
  assert.match(route, /mobileJobRangeBounds\(business\.timezone,query\.data\.range\)/);
  assert.match(route, /\.eq\("job_assignments\.is_active",true\)/);
  assert.match(route, /\.order\("starts_at"/);
  assert.match(route, /\.limit\(query\.data\.limit\+1\)/);
  assert.match(route, /truncated=.*length>query\.data\.limit/);
  assert.doesNotMatch(route, /stripe|payment|invoice|twilio|sms|transition_assigned_job_status/i);
});

test("native job screens explicitly request only their authorized scopes and isolate the cache", async () => {
  const [technician, office] = await Promise.all([
    read("apps/mobile/app/(technician)/technician/[businessId].tsx"),
    read("apps/mobile/app/(office)/office/[businessId].tsx"),
  ]);
  for (const screen of [technician, office]) {
    assert.match(screen, /\["today","upcoming","past"\]/);
  }
  assert.match(technician, /tenantQueryKey\(userId\?\?"pending",businessId,"jobs",range\)/);
  assert.match(technician, /mobileJobs\(businessId,range,signal,"assigned"\)/);
  assert.match(office, /tenantQueryKey\(userId\?\?"pending",businessId,"jobs",/);
  assert.match(office, /mobileJobs\(businessId,validFilter\?"today":range,signal,validFilter\?"all":scope,validFilter\)/);
  assert.match(office, /workspace\?\.technicianEligible/);
  assert.match(office, /validFilter\?"all":scope/);
  assert.match(technician, /technicianEligible/);
  assert.match(technician, /Showing the first 100/);
  assert.match(office, /Showing the first 100/);
});
