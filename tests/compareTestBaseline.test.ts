import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import test from "node:test";
const {compareBaseline}=createRequire(import.meta.url)("../scripts/compare-test-baseline.mjs") as {compareBaseline: (input:{baseline:any;results:any})=>{ok:boolean;errors:string[]}};
const {uniqueTestNames}=createRequire(import.meta.url)("../scripts/test-result-identities.mjs") as {uniqueTestNames: (names:string[])=>string[]};

const baseline={schemaVersion:1,expectedTests:[{file:"tests/a.test.ts",fullName:"passes"},{file:"tests/new.test.ts",fullName:"new"},{file:"tests/critical.test.ts",fullName:"payment integrity"}],tests:[{file:"tests/a.test.ts",fullName:"passes",status:"failed",classification:"noncritical-reviewed"}],criticalTests:[{file:"tests/critical.test.ts",fullName:"payment integrity"}]};
const results=(overrides={})=>({schemaVersion:1,complete:true,infrastructure:[],files:["tests/a.test.ts","tests/new.test.ts","tests/critical.test.ts"],results:[{file:"tests/a.test.ts",fullName:"passes",status:"failed"},{file:"tests/new.test.ts",fullName:"new",status:"passed"},{file:"tests/critical.test.ts",fullName:"payment integrity",status:"passed"}],...overrides});
test("baseline comparator permits only an exact reviewed noncritical failure",()=>assert.equal(compareBaseline({baseline:{...baseline,approvedBy:["owner"]},results:results()}).ok,true));
test("unapproved baseline additions block",()=>assert.match(compareBaseline({baseline,results:results()}).errors.join("\n"),/explicit approval/));
test("new passing identities are allowed but new failures block",()=>{const approved={...baseline,approvedBy:["owner"]};const pass=compareBaseline({baseline:approved,results:results()});assert.equal(pass.ok,true);const fail=compareBaseline({baseline:approved,results:results({results:results().results.map(row=>row.fullName==="new"?{...row,status:"failed"}:row)})});assert.match(fail.errors.join("\n"),/new failure/);});
test("a reviewed failure that passes is accepted",()=>assert.equal(compareBaseline({baseline:{...baseline,approvedBy:["owner"]},results:results({results:results().results.map(row=>row.fullName==="passes"?{...row,status:"passed"}:row)})}).ok,true));
test("missing tests block",()=>assert.match(compareBaseline({baseline,results:results({results:results().results.filter(row=>row.fullName!=="passes")})}).errors.join("\n"),/missing test/));
test("unexpected skips block",()=>assert.match(compareBaseline({baseline,results:results({results:results().results.map(row=>row.fullName==="payment integrity"?{...row,status:"skipped"}:row)})}).errors.join("\n"),/unexpected skip|critical test/));
test("critical failures block",()=>assert.match(compareBaseline({baseline,results:results({results:results().results.map(row=>row.fullName==="payment integrity"?{...row,status:"failed"}:row)})}).errors.join("\n"),/critical test/));
test("malformed or incomplete results block",()=>assert.match(compareBaseline({baseline,results:{schemaVersion:1,complete:false,infrastructure:[{reason:"crash"}],files:[],results:[]}}).errors.join("\n"),/incomplete|infrastructure|missing test/));
test("missing independent expected inventory blocks instead of falling back to observed results",()=>assert.match(compareBaseline({baseline:{...baseline,expectedTests:[]},results:results({results:[]})}).errors.join("\n"),/expected test inventory/));
test("duplicate TAP titles receive deterministic occurrence identities",()=>assert.deepEqual(uniqueTestNames(["one","duplicate","duplicate"]),["one","duplicate","duplicate [occurrence 2]"]));
test("committed policy loads approved exceptions and critical inventory from configured paths",()=>{
 const committed=JSON.parse(readFileSync(new URL("../ci/issue-101-baseline.json",import.meta.url),"utf8"));
 const inventoryManifest=JSON.parse(readFileSync(new URL("../ci/issue-101-expected-tests.json",import.meta.url),"utf8"));
 const inventory=inventoryManifest.tests;
 const exceptions=JSON.parse(readFileSync(new URL("../ci/issue-101-proposed-baseline.json",import.meta.url),"utf8"));
 const critical=JSON.parse(readFileSync(new URL("../ci/issue-101-critical-tests.json",import.meta.url),"utf8")).tests;
 assert.equal(inventoryManifest.testCount,inventory.length);
 assert.equal(new Set(inventory.map((test:any)=>`${test.file}::${test.fullName}`)).size,inventory.length);
 assert.equal(exceptions.tests.length,13);assert.deepEqual(exceptions.approvedBy,["owner"]);assert.equal(critical.length,28);
 const rows=inventory.map((test:any)=>({ ...test,status:"passed" }));
 for(const exception of exceptions.tests){const row=rows.find((item:any)=>item.file===exception.file&&item.fullName===exception.fullName);assert.ok(row);row.status="failed";}
 const result=compareBaseline({baseline:committed,results:{schemaVersion:1,complete:true,infrastructure:[],files:[...new Set(rows.map((row:any)=>row.file))],results:rows}});
 assert.equal(result.ok,true,result.errors.join("\n"));
});
