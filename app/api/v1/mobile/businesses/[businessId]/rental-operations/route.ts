import {uuidSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {mobileBusiness,mobileJobRangeBounds} from "@/lib/mobileReadModels";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,range=new URL(request.url).searchParams.get("range");
  if(!uuidSchema.safeParse(businessId).success||!range||!["today","upcoming","past"].includes(range))throw new MobileApiError("VALIDATION_FAILED","Invalid operation range.",400);
  const context=await createMobileAuthorizationContext(request);requireMobileWorkspace(context,businessId);
  const technician=context.techniciansByBusinessId.get(businessId);
  if(!technician)throw new MobileApiError("FORBIDDEN","Technician access required.",403);
  const business=await mobileBusiness(context,businessId),bounds=mobileJobRangeBounds(business.timezone,range as "today"|"upcoming"|"past");
  const {data,error}=await context.supabase.from("rental_operations")
   .select("id,job_id,booking_number,operation_type,status,starts_at,customer_name,assignments:rental_operation_assignments!rental_operation_assignments_tenant_fk!inner(technician_id,is_active)")
   .eq("business_id",businessId).eq("assignments.technician_id",technician.id).eq("assignments.is_active",true)
   .gte("starts_at",bounds.start).lt("starts_at",bounds.end).order("starts_at",{ascending:bounds.ascending}).order("id").limit(101);
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Operations unavailable.",503,true);
  const rows=data??[],jobIds=[...new Set(rows.map(r=>r.job_id).filter(Boolean))] as string[];
  const parents=jobIds.length?await context.supabase.from("job_assignments").select("job_id").eq("business_id",businessId)
   .eq("technician_id",technician.id).eq("is_active",true).in("job_id",jobIds):{data:[],error:null};
  if(parents.error)throw new MobileApiError("SERVICE_UNAVAILABLE","Assignments unavailable.",503,true);
  const existing=new Set((parents.data??[]).map(r=>r.job_id));
  return mobileSuccess({timezone:business.timezone,truncated:rows.length>100,items:rows.slice(0,100).filter(r=>r.job_id&&!existing.has(r.job_id)&&r.status!=="canceled")
   .map(r=>({id:r.id,number:Number(r.booking_number),type:r.operation_type,status:r.status,startsAt:r.starts_at,customer:r.customer_name||"Customer"}))},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
