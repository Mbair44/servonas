import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const migration=readFileSync("supabase/migrations/20261128000300_employee_hiring_compensation_onboarding.sql","utf8");
const hiringAction=readFileSync("app/app/[businessSlug]/recruiting/actions.ts","utf8");
const applicationPage=readFileSync("app/app/[businessSlug]/recruiting/jobs/[jobId]/applications/[applicationId]/page.tsx","utf8");

test("hiring uses the existing employee identity with tenant composite foreign keys",()=>{
 assert.match(migration,/foreign key\(business_id,employee_id\) references public\.employees\(business_id,id\)/);
 assert.match(migration,/foreign key\(business_id,application_id\) references public\.job_applications\(business_id,id\)/);
 assert.match(migration,/unique\(business_id,application_id\),unique\(business_id,employee_id\)/);
 assert.match(migration,/Only hired applicants can be onboarded/);
 assert.match(migration,/A matching employee exists; select that employee to link/);
});

test("compensation is owner/admin-only, effective dated, and preserves history",()=>{
 assert.match(migration,/owners admins read compensation/);
 assert.match(migration,/owners admins add compensation/);
 assert.doesNotMatch(migration,/manage compensation" on public\.employee_compensation_rates for all/);
 assert.match(migration,/Employee compensation periods cannot overlap/);
 assert.match(migration,/set_employee_compensation/);
 assert.match(migration,/effective_end_date=p_effective_start_date-1/);
 assert.match(migration,/grant execute on function public\.set_employee_compensation[^\n]+ to authenticated/);
});

test("conversion is explicit and does not occur merely by marking an application hired",()=>{
 assert.match(hiringAction,/hire_recruiting_applicant/);
 assert.match(applicationPage,/app\.status===\"hired\"/);
 assert.match(applicationPage,/Hire &amp; onboard/);
 assert.match(applicationPage,/View employee/);
});
