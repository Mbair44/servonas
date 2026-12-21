import {requireMobileRentalOperation} from "@/lib/mobileAssignedRentalOperation";
import {rentalOperationTransitionRequestSchema,uuidSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {transitionAssignedRentalOperation} from "@/lib/assignedRentalOperation";
import {nextAssignedOperationStatus} from "@/lib/mobileRentalDetail";
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;jobId:string;operationId:string}>}){
  const requestId=newMobileRequestId();
  try{
    const {businessId,jobId,operationId}=await params,input=rentalOperationTransitionRequestSchema.safeParse(await request.json().catch(()=>null));
    if(!input.success||![businessId,jobId,operationId].every(id=>uuidSchema.safeParse(id).success))throw new MobileApiError("VALIDATION_FAILED","Invalid operation update.",400);
    const context=await createMobileAuthorizationContext(request);requireMobileWorkspace(context,businessId);
    await requireMobileRentalOperation(context,businessId,operationId,jobId);
    const {data:operation,error}=await context.supabase.from("rental_operations").select("id,booking_id,job_id,operation_type,status,schedule_confirmed")
      .eq("business_id",businessId).eq("job_id",jobId).eq("id",operationId).maybeSingle();
    if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Operation is unavailable.",503,true);
    if(!operation)throw new MobileApiError("NOT_FOUND","Operation unavailable.",404);
    if(operation.status!==input.data.status&&nextAssignedOperationStatus(operation.status,operation.schedule_confirmed)!==input.data.status)
      throw new MobileApiError("PRECONDITION_FAILED","Operation changed. Refresh and try again.",412);
    const result=await transitionAssignedRentalOperation(context.supabase,operation,input.data.status,input.data.requestId);
    if(result.error)throw new MobileApiError("PRECONDITION_FAILED","Complete the required operation and equipment steps first.",412);
    return mobileSuccess({status:input.data.status,attention:result.attention},requestId);
  }catch(error){return handleMobileApiError(error,requestId);}
}
