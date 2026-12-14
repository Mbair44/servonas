#!/usr/bin/env node
import {readFileSync,writeFileSync} from "node:fs";

const [resultsPath,previousPath,outputPath]=process.argv.slice(2);
if(!resultsPath||!previousPath||!outputPath){
 console.error("usage: generate-expected-test-inventory.mjs RESULTS PREVIOUS_INVENTORY OUTPUT_INVENTORY");
 process.exit(2);
}
const results=JSON.parse(readFileSync(resultsPath,"utf8"));
const previous=JSON.parse(readFileSync(previousPath,"utf8"));
if(results.schemaVersion!==1||results.complete!==true||results.infrastructure?.length){
 console.error("refusing to generate inventory from incomplete test results");
 process.exit(1);
}
const currentRows=(results.results??[]).map(test=>({file:test.file,fullName:test.fullName}));
const current=new Map(currentRows.map(test=>[`${test.file}::${test.fullName}`,test]));
if(current.size!==currentRows.length){
 console.error("refusing to generate inventory with duplicate file/test identities");
 process.exit(1);
}
const normalizeIdentity=test=>`${test.file}::${test.fullName.replace(/\s+#\s+(?:SKIP|TODO)\b.*$/,"" ).trim()}`;
const reviewedReconciliations=[
 {
  previous:{file:"tests/multiTechnicianJobs.test.ts",fullName:"create and edit job submit a technician list and validate every schedule"},
  replacement:{file:"tests/multiTechnicianJobs.test.ts",fullName:"create and edit job preserve scheduling validation while assignment uses rental sync"},
  disposition:"renamed-and-extended",
  reason:"origin/main PR #1102 retained form, schedule, and technician-list assertions under a revised title and added assignment-sync/conflict checks."
 },
 {
  previous:{file:"tests/mobileFulfillmentProjection.test.ts",fullName:"mobile job details expose only applied fulfillment instructions"},
  replacement:{file:"tests/mobileFulfillmentProjection.test.ts",fullName:"mobile job details remain compatible with the distributed build"},
  disposition:"replaced-by-mainline-compatibility-contract",
  reason:"origin/main PR #1103 removed the mobile query for the not-yet-installed fulfillment relation to preserve Build 10 compatibility; the web employee job detail still renders committed fulfillment instructions."
 },
 {
  previous:{file:"tests/salesPerformance.test.ts",fullName:"tenant managers and Servonas platform admins can see Sales Performance"},
  replacement:{file:"tests/salesPerformance.test.ts",fullName:"Sales Performance dashboard is limited to owner admin and verified platform-admin roles"},
  disposition:"replaced-by-Jira-127-financial-authorization-policy",
  reason:"Jira #127 denies manager financial access by default; the replacement retains owner/admin and verified platform-admin access while asserting manager, staff, and technician denial."
 }
];
const reconciliationByPrevious=new Map(reviewedReconciliations.map(item=>[`${item.previous.file}::${item.previous.fullName}`,item]));
if(reconciliationByPrevious.size!==reviewedReconciliations.length||reviewedReconciliations.some(item=>!current.has(`${item.replacement.file}::${item.replacement.fullName}`))){
 console.error("refusing to apply an unknown or stale reviewed identity reconciliation");
 process.exit(1);
}
const missing=(previous.tests??[]).filter(test=>!current.has(normalizeIdentity(test))&&!reconciliationByPrevious.has(normalizeIdentity(test)));
if(missing.length){
 console.error(`refusing to remove ${missing.length} previously inventoried test identity/identities`);
 for(const test of missing)console.error(`missing: ${test.file}::${test.fullName}`);
 process.exit(1);
}
const reconciledIdentities=reviewedReconciliations.filter(item=>(previous.tests??[]).some(test=>normalizeIdentity(test)===`${item.previous.file}::${item.previous.fullName}`));
const previousTests=(previous.tests??[]).filter(test=>!reconciliationByPrevious.has(normalizeIdentity(test))).map(test=>({file:test.file,fullName:test.fullName.replace(/\s+#\s+(?:SKIP|TODO)\b.*$/,"" ).trim()}));
const retained=new Set(previousTests.map(test=>`${test.file}::${test.fullName}`));
const tests=[...previousTests,...currentRows.filter(test=>!retained.has(`${test.file}::${test.fullName}`))];
const inventory={
 schemaVersion:1,
 source:"candidate",
 baseSha:process.env.EXPECTED_TEST_BASE_SHA||previous.baseSha,
 generatedWith:"scripts/generate-expected-test-inventory.mjs",
 reconciledIdentities,
 testCount:tests.length,
 tests
};
const metadata=Object.entries(inventory).filter(([key])=>key!=="tests").map(([key,value])=>`  ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(",\n");
const rows=tests.map(test=>`  {\n    "file": ${JSON.stringify(test.file)},\n    "fullName": ${JSON.stringify(test.fullName)}\n  }`).join(",\n");
writeFileSync(outputPath,`{\n${metadata},\n  "tests": [\n${rows}\n  ]\n}\n`);
console.log(`Generated ${tests.length} expected test identities; retained ${previous.tests.length-reconciledIdentities.length} exact identities and recorded ${reconciledIdentities.length} reviewed replacements.`);
