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
const missing=(previous.tests??[]).filter(test=>!current.has(normalizeIdentity(test)));
if(missing.length){
 console.error(`refusing to remove ${missing.length} previously inventoried test identity/identities`);
 for(const test of missing)console.error(`missing: ${test.file}::${test.fullName}`);
 process.exit(1);
}
const previousTests=(previous.tests??[]).map(test=>({file:test.file,fullName:test.fullName.replace(/\s+#\s+(?:SKIP|TODO)\b.*$/,"" ).trim()}));
const retained=new Set(previousTests.map(test=>`${test.file}::${test.fullName}`));
const tests=[...previousTests,...currentRows.filter(test=>!retained.has(`${test.file}::${test.fullName}`))];
const inventory={
 schemaVersion:1,
 source:"candidate",
 baseSha:process.env.EXPECTED_TEST_BASE_SHA||previous.baseSha,
 generatedWith:"scripts/generate-expected-test-inventory.mjs",
 testCount:tests.length,
 tests
};
const metadata=Object.entries(inventory).filter(([key])=>key!=="tests").map(([key,value])=>`  ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(",\n");
const rows=tests.map(test=>`  {\n    "file": ${JSON.stringify(test.file)},\n    "fullName": ${JSON.stringify(test.fullName)}\n  }`).join(",\n");
writeFileSync(outputPath,`{\n${metadata},\n  "tests": [\n${rows}\n  ]\n}\n`);
console.log(`Generated ${tests.length} expected test identities; retained all ${previous.tests.length} previously inventoried identities.`);
