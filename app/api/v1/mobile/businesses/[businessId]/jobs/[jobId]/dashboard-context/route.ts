import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileJobAssignment} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;jobId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,jobId}=await params,context=await createMobileAuthorizationContext(request);
  const assignment=await requireMobileJobAssignment(context,businessId,jobId);
  const {data,error}=await context.supabase.from("rental_operations").select("operation_type,equipment_summary,assignments:rental_operation_assignments!rental_operation_assignments_tenant_fk!inner(technician_id,is_active)")
   .eq("business_id",businessId).eq("job_id",jobId)
   .eq("assignments.technician_id",assignment.technicianId).eq("assignments.is_active",true);
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Operation context is unavailable.",503,true);
  return mobileSuccess({equipmentSummaries:[...new Set((data??[]).map(r=>r.equipment_summary).filter((s):s is string=>typeof s==="string"&&!!s.trim()).map(s=>s.trim().slice(0,300)))].slice(0,10),operationTypes:[...new Set((data??[]).map(r=>r.operation_type).filter(t=>t==="delivery"||t==="pickup"))]},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
