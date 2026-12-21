import {createHash} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import type {AssignmentContext,AssignmentRequest,AssignmentWindow,AssignmentResult} from "@servonas/shared";
import {MobileApiError,requireMobileWorkspace,type MobileAuthorizationContext} from "@/lib/mobileApi";
import {canManageCustomers} from "@/lib/access";
import {getCapabilityAccess} from "@/lib/entitlements/service";
import {loadMobileAssignableEmployees} from "@/lib/mobileAssignableEmployees";
import {validateTechnicianAssignmentConflict} from "@/lib/jobScheduling";
import {enforcesTechnicianScheduleConflicts,intervalsOverlap} from "@/lib/schedulingRules";
import {JobNotificationService} from "@/lib/communications/jobNotificationService";

const unavailable=()=>new MobileApiError("SERVICE_UNAVAILABLE","Assignments could not be verified. Try again.",503,true);
export async function authorizeAssignment(context:MobileAuthorizationContext,businessId:string){
  const workspace=requireMobileWorkspace(context,businessId);
  if(!canManageCustomers(workspace.membershipRole))throw new MobileApiError("FORBIDDEN","Job assignment access is required.",403);
  const access=await getCapabilityAccess(context.supabase,businessId,"job_management");
  if(!access.allowed)throw new MobileApiError("FORBIDDEN","Job management is unavailable.",403);
}
export function assignmentRequestId(id:string,type:string){
  const h=createHash("sha256").update(id+":"+type).digest("hex").slice(0,32).split("");
  h[12]="5";h[16]=((parseInt(h[16],16)&3)|8).toString(16);
  const s=h.join("");return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join("-");
}
export function assignmentPrimary(window:AssignmentWindow){
  return window.assignments.find(a=>a.role==="primary")?.technicianId??null;
}
export function assignmentTypes(target:AssignmentRequest["target"]):AssignmentWindow["type"][]{
  return target==="both"?["delivery","pickup"]:[target];
}

export async function loadAssignmentContext(db:SupabaseClient,businessId:string,jobId:string):Promise<AssignmentContext>{
  const [job,operations,jobAssignments,business,employees,profiles]=await Promise.all([
    db.from("jobs").select("id,job_number,title,starts_at,ends_at,status").eq("business_id",businessId).eq("id",jobId).eq("is_deleted",false).maybeSingle(),
    db.from("rental_operations").select("id,operation_type,status,starts_at,ends_at,schedule_confirmed").eq("business_id",businessId).eq("job_id",jobId),
    db.from("job_assignments").select("id,technician_id,assignment_role").eq("business_id",businessId).eq("job_id",jobId).eq("is_active",true),
    db.from("businesses").select("timezone").eq("id",businessId).single(),
    loadMobileAssignableEmployees(db,businessId),
    db.from("technician_profiles").select("id,technician_status").eq("business_id",businessId),
  ]);
  if(job.error||operations.error||jobAssignments.error||business.error||profiles.error)throw unavailable();
  if(!job.data)throw new MobileApiError("NOT_FOUND","Job unavailable.",404);
  const ops=operations.data??[];
  const ids=ops.map(o=>o.id);
  const assignments=ids.length?await db.from("rental_operation_assignments").select("id,operation_id,technician_id,assignment_role,assignment_source")
    .eq("business_id",businessId).in("operation_id",ids).eq("is_active",true):{data:[],error:null};
  if(assignments.error)throw unavailable();
  const editable=(status:string)=>!["completed","canceled","cancelled","declined","refunded","expired"].includes(status);
  const normalize=(a:{id:string;technician_id:string;assignment_role:string})=>({id:a.id,technicianId:a.technician_id,role:a.assignment_role==="primary"?"primary" as const:"secondary" as const});
  const windows:AssignmentWindow[]=ops.flatMap(o=>o.operation_type==="delivery"||o.operation_type==="pickup"?[{
    type:o.operation_type as "delivery"|"pickup",operationId:o.id,startsAt:o.starts_at,endsAt:o.ends_at,
    inheritsJob:!(assignments.data??[]).some(a=>a.operation_id===o.id&&a.assignment_role==="primary"&&a.assignment_source==="explicit"),
    confirmed:o.schedule_confirmed===true,editable:editable(o.status)&&editable(job.data!.status),
    assignments:(assignments.data??[]).filter(a=>a.operation_id===o.id).map(normalize),
  }]:[]);
  windows.push({type:"job",operationId:null,startsAt:job.data.starts_at,endsAt:job.data.ends_at,
    confirmed:true,editable:editable(job.data.status)&&windows.every(w=>w.editable),assignments:(jobAssignments.data??[]).map(normalize)});
  return {jobId,jobNumber:Number(job.data.job_number),title:job.data.title??"Job",timezone:business.data?.timezone||"America/Phoenix",
    windows,employees:employees.filter(e=>profiles.data?.some(p=>p.id===e.id&&p.technician_status!=="off_duty")).map(e=>({id:e.id,name:e.displayName}))};
}

/** Check the same routing policy and job conflict rules used by web assignment.
 * Operation-only assignments are also considered, including independent sibling operations. */
export async function assignmentConflict(db:SupabaseClient,businessId:string,jobId:string,window:AssignmentWindow,technicianId:string){
  if(!window.startsAt||!window.endsAt)return null;
  const start=new Date(window.startsAt),end=new Date(window.endsAt);
  const jobConflict=await validateTechnicianAssignmentConflict({supabase:db,businessId,startsAt:start,endsAt:end,technicianId,excludeJobId:jobId});
  if(jobConflict)return jobConflict;
  const [policy,rows]=await Promise.all([
    db.from("business_routing_policies").select("enforce_technician_schedule_conflicts").eq("business_id",businessId).maybeSingle(),
    db.from("rental_operation_assignments").select("operation_id,rental_operations!rental_operation_assignments_tenant_fk!inner(id,job_id,starts_at,ends_at,status)")
      .eq("business_id",businessId).eq("technician_id",technicianId).eq("is_active",true)
      .lt("rental_operations.starts_at",end.toISOString()).gt("rental_operations.ends_at",start.toISOString()),
  ]);
  if(policy.error||rows.error)return "Technician availability could not be verified.";
  if(!enforcesTechnicianScheduleConflicts(policy.data))return null;
  for(const row of rows.data??[]){
    const raw=row.rental_operations as unknown as {id:string;job_id:string;starts_at:string|null;ends_at:string|null;status:string}|null;
    if(!raw||window.type==="job"&&raw.job_id===jobId||raw.id===window.operationId||!raw.starts_at||!raw.ends_at||["completed","canceled"].includes(raw.status))continue;
    if(intervalsOverlap(start,end,{starts_at:raw.starts_at,ends_at:raw.ends_at}))return "Technician has an overlapping rental operation.";
  }
  return null;
}

export async function checkAssignmentAvailability(db:SupabaseClient,businessId:string,jobId:string,target:AssignmentRequest["target"],technicianId:string){
  const context=await loadAssignmentContext(db,businessId,jobId);
  if(!context.employees.some(e=>e.id===technicianId))throw new MobileApiError("VALIDATION_FAILED","Choose an active eligible technician.",400);
  const windows=assignmentTypes(target).map(type=>context.windows.find(w=>w.type===type));
  if(windows.some(w=>!w||!w.editable))throw new MobileApiError("CONFLICT","This assignment is no longer editable.",409);
  const checked=target==="job"?[...(windows as AssignmentWindow[]),...context.windows.filter(w=>w.type!=="job"&&w.inheritsJob)]:windows as AssignmentWindow[];
  for(const w of checked){
    if(assignmentPrimary(w)===technicianId)continue;
    const conflict=await assignmentConflict(db,businessId,jobId,w,technicianId);
    if(conflict)return {conflict};
  }
  if(windows.length===2){
    const [a,b]=windows as AssignmentWindow[];
    const policy=await db.from("business_routing_policies").select("enforce_technician_schedule_conflicts").eq("business_id",businessId).maybeSingle();
    if(policy.error)throw unavailable();
    if(a.startsAt&&a.endsAt&&b.startsAt&&b.endsAt&&enforcesTechnicianScheduleConflicts(policy.data)&&
      intervalsOverlap(new Date(a.startsAt),new Date(a.endsAt),{starts_at:b.startsAt,ends_at:b.endsAt}))return {conflict:"Delivery and pickup windows overlap."};
  }
  return {conflict:null};
}

export async function saveTechnicianAssignment(db:SupabaseClient,businessId:string,jobId:string,input:AssignmentRequest,notify:(id:string)=>Promise<unknown>=JobNotificationService.technicianAssigned):Promise<AssignmentResult>{
  const context=await loadAssignmentContext(db,businessId,jobId);
  const types=assignmentTypes(input.target);
  const windows=types.map(type=>context.windows.find(w=>w.type===type));
  if(windows.some(w=>!w||!w.editable))throw new MobileApiError("CONFLICT","This assignment is no longer editable.",409);
  const selected=windows as AssignmentWindow[];
  if(input.expected.length!==types.length||types.some(t=>input.expected.filter(e=>e.type===t).length!==1))
    throw new MobileApiError("VALIDATION_FAILED","Review the selected operations.",400);
  if(input.technicianId&&!context.employees.some(e=>e.id===input.technicianId))
    throw new MobileApiError("VALIDATION_FAILED","Choose an active eligible technician.",400);
  for(const w of selected){
    const expected=input.expected.find(e=>e.type===w.type)!;
    if(assignmentPrimary(w)!==expected.primaryId&&assignmentPrimary(w)!==input.technicianId)
      throw new MobileApiError("CONFLICT","Assignments changed. Refresh and review before saving.",409);
  }
  if(input.technicianId){
    const {conflict}=await checkAssignmentAvailability(db,businessId,jobId,input.target,input.technicianId);
    if(conflict)throw new MobileApiError("CONFLICT",conflict,409);
  }
  const results:AssignmentResult["results"]=[];
  // Each canonical RPC is independently committed. Return each outcome so a
  // partial result can be reviewed before retrying the remaining operation.
  for(const w of selected){
    if(assignmentPrimary(w)===input.technicianId){results.push({type:w.type,ok:true});continue;}
    try{
      const requestId=assignmentRequestId(input.requestId,w.type);
      let error:{code?:string}|null=null;
      if(w.type==="job"){
        const helpers=w.assignments.filter(a=>a.role==="secondary").map(a=>a.technicianId).filter(id=>id!==input.technicianId);
        // The canonical array treats its first element as primary. Removing the
        // primary also removes helpers, so require explicit review in that case.
        if(!input.technicianId&&helpers.length)throw new Error("Remove job helpers in the web app before unassigning the primary.");
        ({error}=await db.rpc("set_job_technicians_with_rental_sync_v1",{p_job_id:jobId,p_technician_ids:input.technicianId?[input.technicianId,...helpers]:[],p_request_id:requestId}));
        if(!error&&input.technicianId)await notify(jobId);
      }else if(input.technicianId){
        ({error}=await db.rpc("set_rental_operation_assignment_v1",{p_operation_id:w.operationId,p_technician_id:input.technicianId,p_assignment_role:"primary",p_request_id:requestId}));
      }else{
        const primary=w.assignments.find(a=>a.role==="primary");
        if(primary)({error}=await db.rpc("remove_rental_operation_assignment_v1",{p_assignment_id:primary.id,p_request_id:requestId}));
      }
      results.push({type:w.type,ok:!error,...(error?{message:"Assignment could not be saved. Refresh and review."}:{})});
    }catch(error){results.push({type:w.type,ok:false,message:error instanceof Error?error.message:"Assignment could not be saved."});}
  }
  if(results.some(r=>r.ok)){
    const refreshed=await loadAssignmentContext(db,businessId,jobId);
    for(const result of results){
      if(result.ok){
        const window=refreshed.windows.find(w=>w.type===result.type);
        if(!window||assignmentPrimary(window)!==input.technicianId){
          result.ok=false;result.message="Assignment changed again. Refresh and review.";
        }
      }
    }
  }
  return {results};
}
