import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {parseTapStatuses}=createRequire(import.meta.url)("../scripts/parse-test-tap.mjs") as {parseTapStatuses:(output:string)=>Array<{fullName:string;status:string}>};

test("baseline TAP parser preserves skipped status and exact identity",()=>{
 assert.deepEqual(parseTapStatuses("ok 1 - PostgreSQL migration # SKIP local database unavailable\nok 2 - normal behavior\nnot ok 3 - regression\n").map(({fullName,status})=>({fullName,status})),[
  {fullName:"PostgreSQL migration",status:"skipped"},
  {fullName:"normal behavior",status:"passed"},
  {fullName:"regression",status:"failed"},
 ]);
});
