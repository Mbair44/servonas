import test from "node:test";
import assert from "node:assert/strict";
import {packageAmendmentEnabled} from "./packageAmendmentGate.ts";
test("package amendment rollout requires the selected tenant and explicit flags",()=>{
 const env={JIRA136_PACKAGE_BUSINESS_ID:"tenant-a",JIRA136_PACKAGE_PREVIEW_ENABLED:"true"};
 assert.equal(packageAmendmentEnabled("tenant-a","preview",env),true);
 assert.equal(packageAmendmentEnabled("tenant-b","preview",env),false);
 assert.equal(packageAmendmentEnabled("tenant-a","commit",env),false);
 assert.equal(packageAmendmentEnabled("tenant-a","commit",{...env,JIRA136_PACKAGE_COMMIT_ENABLED:"true"}),true);
 assert.equal(packageAmendmentEnabled("tenant-a","preview",{}),false);
});
