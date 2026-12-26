import test from "node:test";
import assert from "node:assert/strict";
import {completeAssignedRental,RentalCompletionError} from "../lib/mobileRentalCompletion";

const fingerprint="a".repeat(32);
const context={bookingId:"00000000-0000-4000-8000-000000000002",manifest:[{key:"slide",name:"Slide",quantity:2}],fingerprint,returned:false,hasException:false};
const input={requestId:"00000000-0000-4000-8000-000000000003",fingerprint,outcome:"returned" as const};
function deps(fail?:string){
 const calls:string[]=[];
 return {calls,async rpc(name:string){calls.push(name);return {data:null,error:name===fail?{code:"42501"}:null};},
  async bill(){calls.push("synthetic-billing-callback");}};
}
test("native completion records return before transition and only then calls the synthetic billing callback",async()=>{
 const d=deps();
 assert.deepEqual(await completeAssignedRental(d,"tenant","job","in_progress",context,input),{outcome:"completed"});
 assert.deepEqual(d.calls,["record_rental_return","transition_assigned_job_status_v2","synthetic-billing-callback"]);
});
test("invalid fingerprints, failed authorization and failed transitions do not invoke billing",async()=>{
 for(const [status,ctx,request,fail,expected] of [
  ["scheduled",context,input,undefined,[]],
  ["in_progress",context,{...input,fingerprint:"b".repeat(32)},undefined,[]],
  ["in_progress",context,input,"record_rental_return",["record_rental_return"]],
  ["in_progress",context,input,"transition_assigned_job_status_v2",["record_rental_return","transition_assigned_job_status_v2"]],
 ] as const){
  const d=deps(fail);
  await assert.rejects(()=>completeAssignedRental(d,"tenant","job",status,ctx,request),RentalCompletionError);
  assert.deepEqual(d.calls,expected);
 }
});
test("completed retries and exception recording never request billing",async()=>{
 const d=deps();
 await completeAssignedRental(d,"tenant","job","completed",{...context,returned:true},input);
 assert.deepEqual(d.calls,[]);
 const result=await completeAssignedRental(d,"tenant","job","in_progress",context,
  {...input,outcome:"exception",items:[{key:"slide",returned:1,damaged:0,missing:1}]});
 assert.deepEqual(result,{outcome:"exception_recorded"});
 assert.deepEqual(d.calls,["record_rental_return"]);
});
