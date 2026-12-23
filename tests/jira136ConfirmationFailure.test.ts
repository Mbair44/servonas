import test from "node:test";
import assert from "node:assert/strict";
import {removalCommitFailure} from "../lib/bookingManage/removalCommitFailure.ts";

test("database rejections are actionable without exposing database details",()=>{
 for(const code of ["PT409","23514","40001"]){
  const result=removalCommitFailure({code,message:"Standalone item changed or is ambiguous"});
  assert.equal(result.status,409);
  assert.equal(result.body.outcome,"rejected");
  assert.match(result.body.error,/refresh|review/i);
 }
 const result=removalCommitFailure({code:"55000",message:"private database detail"});
 assert.doesNotMatch(result.body.error,/private database detail/);
});
test("transport failures retain an unknown outcome",()=>{
 for(const code of ["","ECONNRESET","PGRST000","08006","40003","57P01","57014"]){
  const result=removalCommitFailure({code,message:"connection lost"});
  assert.equal(result.status,504);
  assert.equal(result.body.outcome,"unknown");
 }
});
