import {test} from "node:test";
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {readDashboardTechniciansClockedIn} from "../lib/dashboardTechnicianCount";
import {dashboardTechniciansResponseSchema} from "../packages/shared/src";

const employees=[
 {id:"a",business:"one",active:true,technician:true,assignable:true,shifts:[{open:true,break:true},{open:true,break:true}]},
 {id:"b",business:"one",active:true,technician:true,assignable:true,shifts:[{open:true,break:false}]},
 {id:"c",business:"one",active:true,technician:true,assignable:true,shifts:[{open:false,break:false}]},
 {id:"d",business:"one",active:false,technician:true,assignable:true,shifts:[{open:true,break:false}]},
 {id:"e",business:"one",active:true,technician:false,assignable:true,shifts:[{open:true,break:false}]},
 {id:"f",business:"one",active:true,technician:true,assignable:false,shifts:[{open:true,break:false}]},
 {id:"g",business:"two",active:true,technician:true,assignable:true,shifts:[{open:true,break:false}]}
];
function fixture(options:{allowed?:boolean;fail?:boolean;empty?:boolean}={}){
 const requests:URL[]=[];
 const db=createClient("https://example.supabase.co","test-key",{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input,init)=>{
  const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);requests.push(url);
  if(url.pathname.endsWith("/rpc/has_business_role"))return Response.json(options.allowed!==false);
  if(options.fail)return new Response(null,{status:503});
  assert.equal(init?.method,"HEAD");
  const q=url.searchParams,select=q.get("select")??"";
  assert.match(select,/technician_profiles!technician_profiles_employee_tenant_fk!inner/);
  assert.match(select,/time_shifts!time_shifts_business_id_employee_id_fkey!inner/);
  for(const [key,value] of Object.entries({
   business_id:"eq.one",is_active:"eq.true","technician.business_id":"eq.one",
   "technician.is_active":"eq.true","technician.is_technician":"eq.true",
   "technician.can_be_assigned_jobs":"eq.true","shift.business_id":"eq.one",
   "shift.status":"eq.open","shift.clock_out_at":"is.null"
  }))assert.equal(q.get(key),value);
  const count=options.empty?0:employees.filter(e=>e.business==="one"&&e.active&&e.technician&&e.assignable&&e.shifts.some(s=>s.open)).length;
  return new Response(null,{status:200,headers:{"content-range":`0-0/${count}`}});
 }}});
 return {db,requests};
}
test("counts eligible employees once, including open breaks, scoped to tenant",async()=>{
 const {db,requests}=fixture();
 assert.deepEqual(await readDashboardTechniciansClockedIn(db,"one","owner"),{status:"ok",count:2});
 assert.equal(requests.length,2);
 assert.deepEqual(await readDashboardTechniciansClockedIn(fixture({empty:true}).db,"one","admin"),{status:"ok",count:0});
});
test("denies managers and staff before querying and checks existing workforce membership",async()=>{
 for(const role of ["manager","staff"]){
  const {db,requests}=fixture();assert.deepEqual(await readDashboardTechniciansClockedIn(db,"one",role),{status:"forbidden"});assert.equal(requests.length,0);
 }
 const {db,requests}=fixture({allowed:false});
 assert.deepEqual(await readDashboardTechniciansClockedIn(db,"one","owner"),{status:"forbidden"});assert.equal(requests.length,1);
});
test("query failures remain unavailable, never zero",async()=>{
 assert.deepEqual(await readDashboardTechniciansClockedIn(fixture({fail:true}).db,"one","admin"),{status:"unavailable"});
 assert.equal(dashboardTechniciansResponseSchema.safeParse({data:{techniciansClockedIn:-1},requestId:"x"}).success,false);
});
