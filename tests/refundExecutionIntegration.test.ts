import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("commit endpoint leaves refund intents for explicit review",()=>{
 const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/commit/route.ts",import.meta.url),"utf8");
 assert.match(source,/commit_ticket39_unpaid_setup_amendment/);
 assert.doesNotMatch(source,/processAmendmentRefundIntent|refunds\.create/);
 const migration=readFileSync(new URL("../supabase/migrations/20261216130000_jira116_refund_review.sql",import.meta.url),"utf8");
 assert.match(migration,/'manual_review'::text,true/);
});
test("recovery consumer is authenticated and uses the existing orchestrator",()=>{
 const source=readFileSync(new URL("../app/api/internal/ticket39-refund-recovery/route.ts",import.meta.url),"utf8");
 assert.match(source,/TICKET39_REFUND_RECOVERY_TOKEN/);
 assert.match(source,/recoverAmendmentRefundIntents/);
 assert.match(source,/TICKET39_REFUND_EXECUTION_ENABLED/);
const scheduled=readFileSync(new URL("../lib/platformFeeReconciliationRun.ts",import.meta.url),"utf8");
assert.match(scheduled,/recoverAllAmendmentRefundIntents/);
assert.match(scheduled,/TICKET39_REFUND_EXECUTION_ENABLED/);
});
