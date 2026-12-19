import test from "node:test";
import assert from "node:assert/strict";
import {completeAssignedRental,RentalCompletionError} from "../lib/mobileRentalCompletion.ts";
import {rentalCompletionRequestSchema,rentalReturnContextSchema} from "../packages/shared/src/mobile-api/rentalReturn.ts";

const id="00000000-0000-4000-8000-000000000001";
const context={bookingId:id,manifest:[{key:"inventory:1",name:"Chair",quantity:24}],
 fingerprint:"a".repeat(32),returned:false,hasException:false};
const input={requestId:id,fingerprint:context.fingerprint,outcome:"returned" as const};
function deps(fail?:string){
 const calls:string[]=[];
 return {calls,rpc:async(name:string)=>{calls.push(name);return {data:{},error:name===fail?{}:null};},
  bill:async()=>{calls.push("billing");}};
}
test("bulk confirmation uses existing return and guarded transition before billing",async()=>{
 const d=deps();
 assert.deepEqual(await completeAssignedRental(d,id,id,"in_progress",context,input),{outcome:"completed"});
 assert.deepEqual(d.calls,["record_rental_return","transition_assigned_job_status_v2","billing"]);
});
test("a direct completion can use the same custody and billing path",async()=>{
 const d=deps();
 assert.deepEqual(await completeAssignedRental(d,id,id,"dispatched",context,input),{outcome:"completed"});
 assert.deepEqual(d.calls,["record_rental_return","transition_assigned_job_status_v2","billing"]);
});
test("exceptions never complete or bill",async()=>{
 const d=deps();
 const report={...input,outcome:"exception" as const,items:[{key:"inventory:1",returned:23,damaged:0,missing:1}]};
 assert.deepEqual(await completeAssignedRental(d,id,id,"in_progress",context,report),{outcome:"exception_recorded"});
 assert.deepEqual(d.calls,["record_rental_return"]);
});
test("existing guards remain authoritative and no billing occurs on failure",async()=>{
 const d=deps("transition_assigned_job_status_v2");
 await assert.rejects(completeAssignedRental(d,id,id,"in_progress",context,input),
   (e:unknown)=>e instanceof RentalCompletionError&&e.returnRecorded);
 assert.deepEqual(d.calls,["record_rental_return","transition_assigned_job_status_v2"]);
 const stale=deps();
 await assert.rejects(completeAssignedRental(stale,id,id,"in_progress",context,{...input,fingerprint:"b".repeat(32)}));
 assert.deepEqual(stale.calls,[]);
});
test("recorded returns can resume completion without fabricating another receipt",async()=>{
 const d=deps();
 await completeAssignedRental(d,id,id,"in_progress",{...context,returned:true},input);
 assert.deepEqual(d.calls,["transition_assigned_job_status_v2","billing"]);
 const done=deps();
 await completeAssignedRental(done,id,id,"completed",{...context,returned:true},input);
 assert.deepEqual(done.calls,[]);
});
test("contracts reject extra financial data and malformed reports",()=>{
 assert.equal(rentalReturnContextSchema.safeParse(context).success,true);
 assert.equal(rentalReturnContextSchema.safeParse({...context,amount:12}).success,false);
 assert.equal(rentalCompletionRequestSchema.safeParse({...input,amount:12}).success,false);
 assert.equal(rentalCompletionRequestSchema.safeParse({...input,outcome:"exception",items:[{key:"x",returned:-1,damaged:0,missing:1}]}).success,false);
});
