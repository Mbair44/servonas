import {rentalCompletionRequestSchema,uuidSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {requireMobileRentalOperation} from "@/lib/mobileAssignedRentalOperation";
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;operationId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,operationId}=await params,input=rentalCompletionRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!input.success||![businessId,operationId].every(v=>uuidSchema.safeParse(v).success))throw new MobileApiError("VALIDATION_FAILED","Invalid return report.",400);
  const context=await createMobileAuthorizationContext(request),op=await requireMobileRentalOperation(context,businessId,operationId);
  if(op.operation_type!=="pickup")throw new MobileApiError("FORBIDDEN","Pickup access required.",403);
  const {error}=await context.supabase.rpc("record_rental_return",{p_business:businessId,p_job:op.job_id,p_request:input.data.requestId,
   p_fingerprint:input.data.fingerprint,p_outcome:input.data.outcome,p_items:input.data.outcome==="exception"?input.data.items:null});
  if(error)throw new MobileApiError("PRECONDITION_FAILED","Return could not be recorded. Refresh and review the equipment report.",412);
  return mobileSuccess({recorded:true},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
