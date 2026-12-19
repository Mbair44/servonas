import test from "node:test";
import assert from "node:assert/strict";
import {workflowTransitions,technicianWorkflowTransitions} from "../lib/jobs/workflowPolicy";

test("flexible completion is available only from active operational statuses",()=>{
 for(const status of ["dispatched","en_route","arrived","in_progress"] as const){
  assert.ok(workflowTransitions(status,false).includes("completed"));
  assert.ok(technicianWorkflowTransitions(status,false).includes("completed"));
 }
 for(const status of ["draft","pending","scheduled","canceled","declined"] as const)
  assert.ok(!workflowTransitions(status,false).includes("completed"));
});
test("enforced field progression retains its sequence",()=>{
 assert.deepEqual(technicianWorkflowTransitions("dispatched",true),["en_route"]);
 assert.deepEqual(technicianWorkflowTransitions("en_route",true),["arrived"]);
 assert.deepEqual(technicianWorkflowTransitions("arrived",true),["in_progress"]);
 assert.deepEqual(technicianWorkflowTransitions("in_progress",true),["completed"]);
 assert.ok(!workflowTransitions("dispatched",true).includes("completed"));
});
