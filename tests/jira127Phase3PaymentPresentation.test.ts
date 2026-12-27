import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {operationalPaymentIndicator,employeeOperationalPaymentState} from "../packages/shared/src/operationalPaymentIndicator.ts";

test("delivery and pickup use the same fail-closed indicators",()=>{
 for(const operation of ["delivery","pickup"]){
  for(const [state,label] of [
   ["fully_paid","Payment confirmed"],["payment_required_before_delivery","Payment required before delivery"],
   ["no_payment_required","No payment required"],["outstanding_balance","Contact office before completing delivery"],
   ["financial_state_unavailable","Contact office before completing delivery"],["office_attention_required","Contact office before completing delivery"],
  ]) assert.equal(operationalPaymentIndicator(employeeOperationalPaymentState(state)),label,operation);
 }
});
test("staff link and legacy swap entry points remain guarded",()=>{
 const read=(p:string)=>readFileSync(p,"utf8");
 const links=read("app/app/[businessSlug]/jobs/[jobId]/manageBookingActions.ts");
 const followup=read("app/app/[businessSlug]/jobs/[jobId]/bookingFollowUpActions.ts");
 const actions=read("app/app/[businessSlug]/jobs/actions.ts");
 assert.match(links,/await requireFinancialWorkspace\(slug\)/);
 assert.match(followup,/await requireFinancialWorkspace\(slug\)/);
 const guard=actions.indexOf("Rental replacements require a booking amendment");
 const update=actions.indexOf('from("jobs").update({ ...(financialAccess?editablePayload:operationalPayload)');
 assert.ok(guard>=0&&update>guard);
 assert.doesNotMatch(actions,/rpc\("swap_booking_rental_item"/);
});
