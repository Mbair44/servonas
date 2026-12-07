import assert from "node:assert/strict";
import {createRequire} from "node:module";
import test from "node:test";
const {compareBaseline}=createRequire(import.meta.url)("../scripts/compare-test-baseline.mjs") as {compareBaseline: (input:{baseline:any;results:any})=>{ok:boolean;errors:string[]}};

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
