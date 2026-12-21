import {requireMobileRentalOperation} from "@/lib/mobileAssignedRentalOperation";
import {rentalChecklistRequestSchema,uuidSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {readAuthorizedRentalManifest,saveAuthorizedRentalManifestProgress} from "@/lib/rentalEquipmentManifestServer";
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;jobId:string;operationId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,jobId,operationId}=await params,input=rentalChecklistRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!input.success||![businessId,jobId,operationId].every(id=>uuidSchema.safeParse(id).success))throw new MobileApiError("VALIDATION_FAILED","Invalid checklist entry.",400);
  const context=await createMobileAuthorizationContext(request);requireMobileWorkspace(context,businessId);await requireMobileRentalOperation(context,businessId,operationId,jobId);
  const {data:op,error}=await context.supabase.from("rental_operations").select("id,booking_id,operation_type,status")
   .eq("business_id",businessId).eq("job_id",jobId).eq("id",operationId).maybeSingle();
  const {data:assigned,error:assignmentError}=await context.supabase.rpc("is_active_assigned_rental_operation",{p_business_id:businessId,p_operation_id:operationId});
  if(error||assignmentError)throw new MobileApiError("SERVICE_UNAVAILABLE","Checklist access is unavailable.",503,true);
  if(!op||!assigned||["completed","canceled"].includes(op.status))throw new MobileApiError("FORBIDDEN","Checklist access is unavailable.",403);
  const manifest=await readAuthorizedRentalManifest({businessId,jobId});
  const item=manifest?.status==="ready"?manifest.rows.find(row=>row.key===input.data.key):null;
  if(!item)throw new MobileApiError("PRECONDITION_FAILED","Equipment changed. Refresh the checklist.",412);
  const form=new FormData();
  for(const [key,value] of Object.entries({booking:op.booking_id,phase:op.operation_type==="delivery"?"loading":"pickup",equipment:item.key,required:item.quantity,quantity:input.data.quantity,damaged:input.data.damaged,notes:input.data.notes}))form.set(key,String(value));
  if(!await saveAuthorizedRentalManifestProgress({businessId,jobId,userId:context.user.id},form))throw new MobileApiError("PRECONDITION_FAILED","Checklist could not be saved. Review quantities and refresh.",412);
  return mobileSuccess({saved:true},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
