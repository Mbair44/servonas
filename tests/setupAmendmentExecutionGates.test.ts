import test from "node:test";
import assert from "node:assert/strict";
import {setupAmendmentCommitEnabled} from "../lib/bookingManage/setupAmendmentExecutionGates";

test("unpaid execution can be enabled without enabling paid amendments",()=>{
 const unpaid={TICKET39_AMENDMENT_COMMIT_ENABLED:"true",TICKET39_UNPAID_AMENDMENT_COMMIT_ENABLED:"true"};
 assert.equal(setupAmendmentCommitEnabled(0,{}),false);
 assert.equal(setupAmendmentCommitEnabled(0,{TICKET39_UNPAID_AMENDMENT_COMMIT_ENABLED:"true"}),false);
 assert.equal(setupAmendmentCommitEnabled(0,unpaid),true);
 assert.equal(setupAmendmentCommitEnabled(1,unpaid),false);
 assert.equal(setupAmendmentCommitEnabled(1,{...unpaid,TICKET39_PAID_AMENDMENT_COMMIT_ENABLED:"true"}),true);
});
