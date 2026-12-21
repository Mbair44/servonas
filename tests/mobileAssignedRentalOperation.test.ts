import test from "node:test";
import assert from "node:assert/strict";
import {requireMobileRentalOperation} from "../lib/mobileAssignedRentalOperation";
import {MobileApiError} from "../lib/mobileApi";

const business="00000000-0000-4000-8000-000000000001";
const operation="00000000-0000-4000-8000-000000000002";
const job="00000000-0000-4000-8000-000000000003";

function fixture({allowed=true,member=true,queryError=false,jobMatches=true,deleted=false}={}){
 const calls:unknown[]=[];
 const query={
  select(){return this;},
  eq(field:string,value:unknown){calls.push([field,value]);return this;},
  async maybeSingle(){return {data:jobMatches?{id:operation,job_id:job,booking_id:"booking",status:"scheduled"}:null,error:queryError?{}:null};},
 };
 const privileged={
  from(table:string){calls.push(["privileged",table]);return {select(){return this;},eq(field:string,value:unknown){calls.push([field,value]);return this;},async maybeSingle(){return {data:deleted?null:{id:job},error:null};}};},
 };
 const context={workspaces:member?[{id:business}]:[],supabase:{
  async rpc(name:string,args:unknown){calls.push([name,args]);return {data:allowed,error:null};},
  from(table:string){calls.push(["from",table]);return query;},
 }};
 return {calls,context:context as never,admin:(()=>privileged) as never};
}

test("operation access requires active workspace and never reads privileged data on denial",async()=>{
 for(const options of [{member:false},{allowed:false},{jobMatches:false},{queryError:true}]){
  const f=fixture(options);
  await assert.rejects(requireMobileRentalOperation(f.context,business,operation,job,f.admin),MobileApiError);
  assert.equal(f.calls.some(c=>Array.isArray(c)&&c[0]==="privileged"),false);
 }
});

test("operation access checks exact tenant, operation and job before privileged lookup",async()=>{
 const f=fixture();
 assert.equal((await requireMobileRentalOperation(f.context,business,operation,job,f.admin)).id,operation);
 assert.deepEqual(f.calls[0],["is_active_assigned_rental_operation",{p_business_id:business,p_operation_id:operation}]);
 for(const pair of [["business_id",business],["id",operation],["job_id",job],["privileged","jobs"],["is_deleted",false]])
  assert.ok(f.calls.some(c=>JSON.stringify(c)===JSON.stringify(pair)));
});

test("deleted jobs fail closed",async()=>{
 const f=fixture({deleted:true});
 await assert.rejects(requireMobileRentalOperation(f.context,business,operation,job,f.admin),MobileApiError);
});
