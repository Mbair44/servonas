import test from "node:test";
import assert from "node:assert/strict";
import {readMobileRentalDetail,rentalDetailFinancial,nextAssignedOperationStatus} from "../lib/mobileRentalDetail";
import {mobileCapabilitiesFor} from "../lib/mobileApi";
import {transitionAssignedRentalOperation} from "../lib/assignedRentalOperation";
const business="00000000-0000-4000-8000-000000000001",bookingId="00000000-0000-4000-8000-000000000002",jobId="00000000-0000-4000-8000-000000000003",tech="00000000-0000-4000-8000-000000000004";
function fixture(role:"owner"|"admin"|"manager"|"staff",assigned=true,status="confirmed"){
 const workspace={id:business,displayName:"Fixture",membershipRole:role,technicianEligible:true,availableCapabilities:mobileCapabilitiesFor(role,true)};
 const calls:{table:string;columns:string;filters:unknown[]}[]=[];
 const tables:Record<string,any>={jobs:{id:jobId},job_assignments:assigned?{assignment_role:"primary"}:null,
  bookings:{id:bookingId,job_id:jobId,booking_number:42,status,customer_id:"customer",rental_starts_at:"2026-03-08T15:00:00Z",rental_ends_at:"2026-03-10T15:00:00Z",delivery_address:"123 Example",notes:"Gate code",total_cents:10000,amount_paid_cents:2500,balance_due_cents:7500},
  customers:{first_name:"Taylor",last_name:"Example",phone:"6025550100",email:"example@example.com"},
  booking_items:[{quantity:2,rental_date:"2026-03-08",item_name_snapshot:"Slide"}],booking_bundle_selections:null,
  rental_operations:[{operation_type:"delivery",status:"completed",starts_at:"2026-03-08T14:00:00Z",ends_at:null,assignments:[{is_active:true,technician_id:tech,technician:{display_name:"Alex"}}]},
   {operation_type:"pickup",status:"scheduled",starts_at:"2026-03-10T15:00:00Z",ends_at:null,assignments:[{is_active:true,technician_id:"other",technician:{display_name:"Sam"}}]}],
  businesses:{timezone:"America/New_York"},job_addons:[],booking_themed_banner_reservations:[]};
 const db={rpc:async()=>({data:{payment_state:"financial_state_unavailable"},error:null}),from(table:string){const call={table,columns:"",filters:[] as unknown[]};calls.push(call);const q:any={select(c:string){call.columns=c;return q;},eq(k:string,v:unknown){call.filters.push([k,v]);return q;},maybeSingle(){return Promise.resolve({data:tables[["operational_bookings","jira127_financial_bookings"].includes(table)?"bookings":table],error:null});},then(resolve:any){return resolve({data:tables[["operational_bookings","jira127_financial_bookings"].includes(table)?"bookings":table],error:null});}};return q;}};
 const context={user:{id:"user"},supabase:db,workspaces:[workspace],techniciansByBusinessId:new Map([[business,{id:tech,employeeId:"employee"}]])} as any;
 return {context,db,calls,workspace};
}
test("office roles receive independent operations and only authorized financial fields",async()=>{
 for(const role of ["owner","admin","manager"] as const){
  const f=fixture(role),d=await readMobileRentalDetail(f.context,business,"booking",bookingId,false,()=>f.db as any);
  assert.equal(d?.operations[0].status,"completed");assert.equal(d?.operations[1].status,"scheduled");
  assert.equal(d?.financial?.balanceCents,role==="manager"?undefined:7500);
  assert.equal(f.calls.find(c=>c.table===(role==="manager"?"operational_bookings":"jira127_financial_bookings"))?.columns.includes("total_cents"),role!=="manager");
  const fields=f.calls.find(c=>c.table===(role==="manager"?"operational_bookings":"jira127_financial_bookings"))!.columns.split(",");
  for(const absent of ["rental_date","first_name","last_name","email","phone"])assert.equal(fields.includes(absent),false);
  assert.equal(rentalDetailFinancial(f.workspace,false),role!=="manager");
 }
});
test("office booking items are loaded after authorization even when user RLS hides them",async()=>{
 const f=fixture("owner");
 const officeDb={rpc:f.db.rpc,from(table:string){
  if(table==="booking_items")throw new Error("User-scoped booking items are hidden by RLS");
  return f.db.from(table);
 }};
 const context={...f.context,supabase:officeDb} as any;
 const detail=await readMobileRentalDetail(context,business,"booking",bookingId,false,()=>f.db as any);
 assert.deepEqual(detail?.equipment,[{name:"Slide",quantity:2}]);
 assert.deepEqual(f.calls.find(c=>c.table==="booking_items")?.filters,[["booking_id",bookingId]]);
});
test("assigned technicians see only their operation and no financial or customer email/notes",async()=>{
 const f=fixture("staff"),d=await readMobileRentalDetail(f.context,business,"job",jobId,true,()=>f.db as any,async()=>null);
 assert.deepEqual(d?.operations.map(o=>o.type),["delivery"]);assert.equal(d?.financial,undefined);
 assert.equal(d?.customer.email,undefined);assert.equal(d?.notes,undefined);
 assert.equal(f.calls.find(c=>c.table==="bookings")?.columns.includes("total_cents"),false);
 await assert.rejects(()=>readMobileRentalDetail(f.context,business,"booking",bookingId,true,()=>f.db as any));
});
test("cross-tenant, revoked assignment, and missing bookings fail closed",async()=>{
 const f=fixture("staff",false);
 await assert.rejects(()=>readMobileRentalDetail(f.context,"other","job",jobId,true,()=>f.db as any),(e:any)=>e.status===403);
 await assert.rejects(()=>readMobileRentalDetail(f.context,business,"job",jobId,true,()=>f.db as any),(e:any)=>e.status===404);
 assert.equal(f.calls.some(c=>c.table==="bookings"),false);
 const office=fixture("owner");office.db.from=()=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:null,error:null})};return q;};
 await assert.rejects(()=>readMobileRentalDetail(office.context,business,"booking",bookingId),(e:any)=>e.status===404);
});
test("completed and canceled bookings retain their authoritative status",async()=>{
 for(const status of ["completed","cancelled"]){const f=fixture("owner",true,status);assert.equal((await readMobileRentalDetail(f.context,business,"booking",bookingId,false,()=>f.db as any))?.status,status);}
});
test("assigned operation actions follow independent schedules and terminal states",()=>{
 assert.equal(nextAssignedOperationStatus("scheduled",true),"dispatched");
 assert.equal(nextAssignedOperationStatus("in_progress",true),"completed");
 assert.equal(nextAssignedOperationStatus("completed",true),null);
 assert.equal(nextAssignedOperationStatus("scheduled",false),null);
});
test("operation progression uses the canonical RPC and reports failures without side effects",async()=>{
 const calls:any[]=[];const db={rpc:async(name:string,args:unknown)=>{calls.push([name,args]);return {data:{replayed:true},error:null};}} as any;
 const op={id:jobId,booking_id:bookingId,job_id:jobId,operation_type:"pickup"};
 assert.equal((await transitionAssignedRentalOperation(db,op,"completed",tech)).error,null);
 assert.deepEqual(calls[0],["transition_assigned_rental_operation_v1",{p_operation_id:jobId,p_status:"completed",p_request_id:tech}]);
 const error={code:"23514"};assert.equal((await transitionAssignedRentalOperation({rpc:async()=>({error})} as any,op,"completed",tech)).error,error);
});
test("an operation assignment alone does not grant mobile job access",async()=>{
 const f=fixture("staff",false);
 await assert.rejects(()=>readMobileRentalDetail(f.context,business,"job",jobId,true,()=>f.db as any),(e:any)=>e.status===404);
 assert.equal(f.calls.some(c=>c.table==="bookings"),false);
});

test("granted manager reads ordinary amounts, while revoked manager receives operational fields only",async()=>{
 const f=fixture("manager");
 f.workspace.availableCapabilities.push("financial_dashboard");
 const allowed=await readMobileRentalDetail(f.context,business,"booking",bookingId,false,()=>f.db as any);
 assert.equal(allowed?.financial?.balanceCents,7500);
 assert.ok(f.calls.some(c=>c.table==="jira127_financial_bookings"&&c.columns.includes("total_cents")));
 f.workspace.availableCapabilities=f.workspace.availableCapabilities.filter(c=>c!=="financial_dashboard");
 f.calls.length=0;
 const revoked=await readMobileRentalDetail(f.context,business,"booking",bookingId,false,()=>f.db as any);
 assert.equal(revoked?.financial,undefined);
 assert.ok(f.calls.some(c=>c.table==="operational_bookings"&&!c.columns.includes("total_cents")));
 assert.doesNotMatch(JSON.stringify(revoked),/total_cents|balance_due_cents|amount_paid_cents|7500/);
});

test("assigned delivery and pickup preserve operational data without leaking priced bundle snapshots",async()=>{
 const f=fixture("staff");
 f.db.from=((original)=> (table:string)=>{
  const q=original(table);
  if(table==="rental_operations"){
   const prior=q.then.bind(q);
   q.then=(resolve:any)=>prior((result:any)=>{
    result.data[0].status="in_progress";
    result.data[1].status="scheduled";
    result.data[1].assignments[0].technician_id=tech;
    return resolve(result);
   });
  }
  if(table==="booking_bundle_selections"){
   const prior=q.maybeSingle.bind(q);
   q.maybeSingle=async()=>({...await prior(),data:{bundle_snapshot:{version:2,packages:[{name:"Party set",quantity:1,priceCents:54321}]},
    selection_snapshot:{direct:[{name:"Slide",quantity:2,unitRateCents:98765}]}}});
  }
  return q;
 })(f.db.from);
 const manifest=async()=>({status:"ready",rows:[{key:"slide",name:"Slide",quantity:2,loading:{quantity:2,damaged:0,notes:"Checked"}}]});
 const detail=await readMobileRentalDetail(f.context,business,"job",jobId,true,()=>f.db as any,manifest as never);
 assert.deepEqual(detail?.packages,["Party set"]);
 assert.deepEqual(detail?.operations.map(o=>o.type),["delivery","pickup"]);
 assert.equal(detail?.operations[0].checklist?.[0].verified,2);
 assert.equal(detail?.operations[1].checklist?.[0].verified,null);
 assert.equal(detail?.customer.phone,"6025550100");
 assert.equal(detail?.financial,undefined);
 assert.doesNotMatch(JSON.stringify(detail),/54321|98765|priceCents|unitRateCents|balanceCents/);
});
