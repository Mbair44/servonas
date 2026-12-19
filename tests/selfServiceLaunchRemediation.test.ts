import test from "node:test";
import assert from "node:assert/strict";
import {workspaceSlugInput,finalizeWorkspaceSlug,isWorkspaceSlug} from "../lib/workspaceSlug.ts";
import {buildBillingSummary} from "../lib/pricing/billingSummary.ts";

test("workspace input preserves a separator as the next word is typed",()=>{
 let value="";
 for(const character of "starter-acceptance-1219") value=workspaceSlugInput(value+character);
 assert.equal(value,"starter-acceptance-1219");
 assert.equal(finalizeWorkspaceSlug(" Starter-Acceptance-1219- "),"starter-acceptance-1219");
 assert.equal(isWorkspaceSlug("starter-acceptance-1219"),true);
 assert.equal(isWorkspaceSlug("starter--acceptance"),false);
 assert.equal(isWorkspaceSlug("-starter"),false);
});
test("self-service Starter displays without activating pricing or a paid subscription",()=>{
 const result=buildBillingSummary({selfServiceStarter:true,manualBookingUsed:4});
 assert.equal(result.planKey,"starter");
 assert.equal(result.monthlyPriceCents,0);
 assert.equal(result.subscriptionStatus,null);
 assert.equal(result.manualBookingLimit,10);
 assert.equal(result.manualBookingUsed,4);
 assert.equal(result.remainingPlatformFeeCapCents,null);
});
test("existing pricing plans keep their existing behavior",()=>{
 assert.equal(buildBillingSummary({planKey:"legacy",selfServiceStarter:true}).planKey,"legacy");
 assert.equal(buildBillingSummary({planKey:"growth",rolloutEnabled:true,selfServiceStarter:true}).planKey,"growth");
 assert.equal(buildBillingSummary({}).planKey,"legacy");
});
