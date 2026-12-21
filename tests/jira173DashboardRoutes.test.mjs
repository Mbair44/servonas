// Run with --experimental-test-module-mocks --import tsx.
import test,{mock} from "node:test";
import assert from "node:assert/strict";

test("dashboard reads require office or active technician assignment and constrain tenant queries",{
 skip:typeof mock.module!=="function"
},async()=>{
 let role="manager",assigned=true,tenant="tenant-a",calls=[];
 class MobileApiError extends Error{constructor(code,message,status){super(message);this.code=code;this.status=status;}}
 const db={from(table){
  const filters=[];const builder={
   select(){return this;},eq(k,v){filters.push([k,v]);return this;},gte(k,v){filters.push([k,v]);return this;},
   in(k,v){filters.push([k,v]);return this;},order(){return this;},
   async maybeSingle(){return {data:{id:tenant,name:"Workspace",timezone:"America/Phoenix"},error:null};},
   async limit(){calls.push([table,filters]);return {data:[],error:null};},
   then(resolve){calls.push([table,filters]);return Promise.resolve({data:[{operation_type:"delivery"}],error:null}).then(resolve);}
  };return builder;
 }};
 const mockFile=(path,exports)=>mock.module(new URL(path,import.meta.url),{exports});
 mockFile("../lib/mobileApi.ts",{
  MobileApiError,newMobileRequestId:()=>"request",
  createMobileAuthorizationContext:async()=>({supabase:db,user:{id:"user"}}),
  requireMobileWorkspace:(_c,id)=>{if(id!==tenant)throw new MobileApiError("FORBIDDEN","Denied",403);return {membershipRole:role};},
  requireMobileJobAssignment:async(_c,id)=>{if(id!==tenant||!assigned)throw new MobileApiError("FORBIDDEN","Denied",403);return {technicianId:"tech-a"};}
 });
 mockFile("../lib/mobileApiResponse.ts",{
  mobileSuccess:data=>Response.json(data),
  handleMobileApiError:error=>Response.json({error:error.message},{status:error.status??500})
 });
 const bookings=await import("../app/api/v1/mobile/businesses/[businessId]/dashboard-bookings/route.ts");
 const context=await import("../app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/dashboard-context/route.ts");
 const req=new Request("https://example.test");
 const params=(id=tenant)=>({params:Promise.resolve({businessId:id,jobId:"job-a"})});
 role="staff";assert.equal((await bookings.GET(req,params())).status,403);
 role="manager";assert.equal((await bookings.GET(req,params("tenant-b"))).status,403);
 assert.equal((await bookings.GET(req,params())).status,200);
 assert.ok(calls.some(([t,f])=>t==="bookings"&&f.some(([k,v])=>k==="business_id"&&v===tenant)));
 calls=[];assigned=false;assert.equal((await context.GET(req,params())).status,403);assert.equal(calls.length,0);
 assigned=true;const result=await context.GET(req,params());assert.deepEqual(await result.json(),{operationTypes:["delivery"],equipmentSummaries:[]});
 assert.ok(calls.some(([t,f])=>t==="rental_operations"&&["business_id","job_id","assignments.technician_id","assignments.is_active"].every(k=>f.some(([key])=>key===k))));
});
