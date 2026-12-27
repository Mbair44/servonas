import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(path,"utf8");
const base="app/app/[businessSlug]";

test("job detail and edit retain tenant boundaries and financial gates",async()=>{
 const [detail,edit]=await Promise.all([read(base+"/jobs/[jobId]/page.tsx"),read(base+"/jobs/[jobId]/edit/page.tsx")]);
 for(const page of [detail,edit]){
  assert.match(page,/requireWorkspace\(businessSlug\)/);
  assert.match(page,/\.eq\("business_id",business\.id\)/);
 }
 assert.match(edit,/financialAccess\?await db\.from\("jobs"\)/);
 assert.match(edit,/hideBilling=\{!financialAccess\}/);
 assert.match(detail,/technician_operational_payment_summary_v2/);
});
test("financial dashboard and billing settings fail closed",async()=>{
 const [dashboard,settings,reconciliation]=await Promise.all([
  read(base+"/page.tsx"),read(base+"/settings/SettingsContent.tsx"),read(base+"/financials/reconciliation/page.tsx")]);
 assert.match(dashboard,/financialAccess&&!financialError&&<article/);
 assert.match(settings,/if\(section==="billing"&&!financialAccess\)notFound\(\)/);
 assert.match(reconciliation,/requireFinancialWorkspace\(businessSlug\)/);
 assert.match(reconciliation,/\.eq\("business_id",business\.id\)/);
});
test("notification visibility and historical payment evidence remain separate",async()=>{
 const [policy,failures]=await Promise.all([
  read("supabase/migrations/20261227050200_acceptance_notification_visibility.sql"),
  read(base+"/financials/payment-failures/page.tsx")]);
 assert.match(policy,/as restrictive for select to authenticated/);
 assert.match(policy,/can_manage_ordinary_financials\(business_id\)/);
 assert.match(failures,/requireFinancialWorkspace\(businessSlug\)/);
 assert.match(failures,/Recorded failed attempt/);
 assert.match(failures,/Verify provider outcome before any collection/);
 assert.match(failures,/Invoice paid · no collection required/);
});
