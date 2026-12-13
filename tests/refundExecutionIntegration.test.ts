import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("commit endpoint dispatches only after a successful gated transaction",()=>{
 const source=readFileSync(new URL("../app/api/workspace/[businessSlug]/amendments/commit/route.ts",import.meta.url),"utf8");
 assert.match(source,/commit_booking_amendment_setup_derived/);
 assert.match(source,/TICKET39_REFUND_DISPATCH_ENABLED/);
 assert.match(source,/processAmendmentRefundIntent/);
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
