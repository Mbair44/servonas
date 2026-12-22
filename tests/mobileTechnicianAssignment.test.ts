import test from "node:test";
import assert from "node:assert/strict";
import {assignmentPrimary,assignmentRequestId,assignmentTypes,authorizeAssignment,loadAssignmentContext,saveTechnicianAssignment,checkAssignmentAvailability} from "../lib/mobileTechnicianAssignment";
import type {AssignmentRequest} from "@servonas/shared";

const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const business=id(1),job=id(2),tech=id(3),other=id(4),delivery=id(5),pickup=id(6);
type Row=Record<string,any>;
function fixture(){
 const tables:Record<string,Row[]>={
  jobs:[{id:job,business_id:business,job_number:156,title:"Illustrative",status:"confirmed",starts_at:null,ends_at:null,is_deleted:false}],
  rental_operations:[{id:delivery,business_id:business,job_id:job,operation_type:"delivery",status:"scheduled",starts_at:"2026-12-22T15:00:00Z",ends_at:"2026-12-22T16:00:00Z",schedule_confirmed:true},
   {id:pickup,business_id:business,job_id:job,operation_type:"pickup",status:"scheduled",starts_at:"2026-12-23T15:00:00Z",ends_at:"2026-12-23T16:00:00Z",schedule_confirmed:false}],
  job_assignments:[],rental_operation_assignments:[],businesses:[{id:business,timezone:"America/Phoenix"}],
  assignable_technician_directory_v1:[{id:tech,employee_id:id(7),preferred_name:"Alex Morgan"},{id:other,employee_id:id(8),preferred_name:"Jordan Lee"}],
  employee_role_assignments:[],technician_profiles:[{id:tech,technician_status:"available"},{id:other,technician_status:"available"}],
  business_routing_policies:[{business_id:business,enforce_technician_schedule_conflicts:true}]
 };
 for(const name of ["assignable_technician_directory_v1","technician_profiles"])for(const row of tables[name])row.business_id=business;
 const calls:{name:string;args:Row}[]=[];let fail:string|null=null;
 class Query{
  filters:((r:Row)=>boolean)[]=[];isSingle=false;limitCount=Infinity;
  constructor(readonly name:string){}
  select(){return this;} eq(k:string,v:any){this.filters.push(r=>r[k]===v);return this;}
  in(k:string,v:any[]){this.filters.push(r=>v.includes(r[k]));return this;}
  lt(){return this;}gt(){return this;}not(){return this;}or(){return this;}neq(k:string,v:any){this.filters.push(r=>r[k]!==v);return this;}
  order(){return this;}limit(n:number){this.limitCount=n;return this;}
  single(){this.isSingle=true;return this;}maybeSingle(){this.isSingle=true;return this;}
  then(resolve:(v:any)=>unknown,reject:(v:any)=>unknown){
   const rows=(tables[this.name]??[]).filter(r=>this.filters.every(f=>f(r))).slice(0,this.limitCount);
   return Promise.resolve({data:this.isSingle?rows[0]??null:rows,error:null}).then(resolve,reject);
  }
 }
 const db={from(name:string){
   return new Query(name);
  },async rpc(name:string,args:Row){
   calls.push({name,args});
   if(name==="platform_access_snapshot"){
    const rows=(tables.business_entitlements??[]).filter(r=>r.business_id===args.p_business_id);
    const suspended=rows.some(r=>r.status==="suspended");
    const current=rows.find(r=>["active","grace_period"].includes(r.status));
    return {data:{plan:suspended?null:current?.entitlement_key??null,suspended,
     complimentary:false,grant_ends_at:null,overrides:{}},error:null};
   }
   if(fail===args.p_operation_id)return {error:{code:"test_failure"}};
   if(name==="set_mobile_technician_assignment_v1"){
    const type=args.p_target;
    if(type==="job"){
     tables.job_assignments=args.p_technician_id?[{id:id(50),business_id:business,job_id:job,technician_id:args.p_technician_id,assignment_role:"primary",is_active:true}]:[];
    }else{
     const operation=type==="delivery"?delivery:pickup;
     if(fail===operation)return {error:{code:"test_failure"}};
     tables.rental_operation_assignments=tables.rental_operation_assignments.filter(a=>a.operation_id!==operation);
     if(args.p_technician_id)tables.rental_operation_assignments.push({id:id(20+calls.length),business_id:business,operation_id:operation,technician_id:args.p_technician_id,assignment_role:"primary",assignment_source:"explicit",is_active:true});
    }
   }
   return {error:null};
  }};
 return {db:db as any,tables,calls,fail:(op:string|null)=>{fail=op;}};
}
const request=(target:AssignmentRequest["target"],technicianId:string|null=tech):AssignmentRequest=>({target,technicianId,requestId:id(90),expected:(target==="both"?["delivery","pickup"] as const:[target]).map(type=>({type,primaryId:null}))});

test("targets and deterministic per-operation request ids",()=>{
 assert.deepEqual(assignmentTypes("both"),["delivery","pickup"]);
 assert.notEqual(assignmentRequestId(id(90),"delivery"),assignmentRequestId(id(90),"pickup"));
 assert.equal(assignmentRequestId(id(90),"delivery"),assignmentRequestId(id(90),"delivery"));
});
test("staff and cross-tenant callers are denied before entitlement lookup",async()=>{
 const context={workspaces:[{id:business,membershipRole:"staff"}]} as any;
 await assert.rejects(()=>authorizeAssignment(context,business),/access is required/);
 await assert.rejects(()=>authorizeAssignment(context,id(99)),/access to this workspace/);
});
test("independent assignment, reassign, unassign and replay use canonical RPCs",async()=>{
 const f=fixture();
 assert.equal((await saveTechnicianAssignment(f.db,business,job,request("delivery"))).results[0].ok,true);
 const pickupRequest=request("pickup",other);
 await saveTechnicianAssignment(f.db,business,job,pickupRequest);
 let context=await loadAssignmentContext(f.db,business,job);
 assert.equal(assignmentPrimary(context.windows.find(w=>w.type==="delivery")!),tech);
 assert.equal(assignmentPrimary(context.windows.find(w=>w.type==="pickup")!),other);
 await saveTechnicianAssignment(f.db,business,job,pickupRequest);
 assert.equal(f.calls.length,2);
 await saveTechnicianAssignment(f.db,business,job,{...request("delivery",other),expected:[{type:"delivery",primaryId:tech}]});
 await saveTechnicianAssignment(f.db,business,job,{...request("delivery",null),expected:[{type:"delivery",primaryId:other}]});
 assert.equal(f.calls.at(-1)?.name,"set_mobile_technician_assignment_v1");
 context=await loadAssignmentContext(f.db,business,job);
 assert.equal(assignmentPrimary(context.windows.find(w=>w.type==="pickup")!),other);
});
test("both reports partial failures and retry skips the successful operation",async()=>{
 const f=fixture();f.fail(pickup);
 const result=await saveTechnicianAssignment(f.db,business,job,request("both"));
 assert.deepEqual(result.results.map(r=>r.ok),[true,false]);
 f.fail(null);
 assert.deepEqual((await saveTechnicianAssignment(f.db,business,job,request("both"))).results.map(r=>r.ok),[true,true]);
 assert.equal(f.calls.length,3);
 assert.equal(f.calls[1].args.p_request_id,f.calls[2].args.p_request_id);
});
test("inactive, cross-tenant, stale and closed assignments fail before writes",async()=>{
 const f=fixture();f.tables.technician_profiles[0].technician_status="off_duty";
 await assert.rejects(()=>saveTechnicianAssignment(f.db,business,job,request("delivery")),/active eligible/);
 await assert.rejects(()=>loadAssignmentContext(f.db,id(99),job));
 f.tables.rental_operations[0].status="completed";
 await assert.rejects(()=>saveTechnicianAssignment(f.db,business,job,request("delivery",other)),/no longer editable/);
 f.tables.rental_operations[0].status="scheduled";
 f.tables.rental_operation_assignments.push({id:id(22),business_id:business,operation_id:delivery,technician_id:other,assignment_role:"primary",assignment_source:"explicit",is_active:true});
 await assert.rejects(()=>saveTechnicianAssignment(f.db,business,job,request("delivery",other===tech?tech:id(8))),/active eligible/);
 await assert.rejects(()=>saveTechnicianAssignment(f.db,business,job,{...request("delivery",other),technicianId:null}),/changed/);
 assert.equal(f.calls.length,0);
});
test("overlapping delivery and pickup conflict without changing schedule",async()=>{
 const f=fixture();f.tables.rental_operations[1].starts_at="2026-12-22T15:30:00Z";f.tables.rental_operations[1].ends_at="2026-12-22T16:30:00Z";
 assert.match((await checkAssignmentAvailability(f.db,business,job,"both",tech)).conflict??"",/overlap/);
 await assert.rejects(()=>saveTechnicianAssignment(f.db,business,job,request("both")),/overlap/);
 assert.equal(f.calls.length,0);
});

test("job assignment uses the guarded RPC and skips sequential replay",async()=>{
 const f=fixture();f.tables.rental_operations=[];
 await saveTechnicianAssignment(f.db,business,job,request("job"));
 await saveTechnicianAssignment(f.db,business,job,request("job"));
 assert.equal(f.calls[0].name,"set_mobile_technician_assignment_v1");assert.equal(f.calls.length,1);
});
test("entitlement and role gates permit office roles and reject disabled job management",async()=>{
 const f=fixture();
 f.tables.business_entitlements=[{business_id:business,entitlement_key:"starter",status:"active",starts_at:"2020-01-01T00:00:00Z",ends_at:null}];
 for(const membershipRole of ["owner","admin","manager"]){
  await authorizeAssignment({workspaces:[{id:business,membershipRole}],supabase:f.db} as any,business);
 }
 f.tables.business_entitlements=[];
 await assert.rejects(()=>authorizeAssignment({workspaces:[{id:business,membershipRole:"manager"}],supabase:f.db} as any,business),/unavailable/);
});
