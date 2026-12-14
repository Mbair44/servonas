import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

test("collection permission history is owner/admin scoped and attributes historical events",()=>{
 const page=readFileSync(new URL("../app/app/[businessSlug]/team/[employeeId]/page.tsx",import.meta.url),"utf8");
 assert.match(page,/financialAuditAccess=canManageFinancials\(role\)/);
 assert.match(page,/financialAuditAccess\?await supabase\.from\("business_activity"\)/);
 assert.match(page,/\.eq\("business_id",business\.id\).*\.eq\("entity_id",employeeId\)/);
 assert.match(page,/employee_collection_permission_granted/);
 assert.match(page,/employee_collection_permission_revoked/);
 assert.match(page,/actorNames\.get\(event\.actor_user_id\)\|\|"Former or unknown team member"/);
 assert.match(page,/employee\.preferred_name\|\|"Former or unknown employee"/);
 assert.match(page,/timeZone:business\.timezone/);
});
