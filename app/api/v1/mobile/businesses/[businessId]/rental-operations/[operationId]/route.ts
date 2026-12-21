import {uuidSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {readAssignedRentalOperation} from "@/lib/mobileAssignedRentalOperation";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;operationId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,operationId}=await params;
  if(![businessId,operationId].every(v=>uuidSchema.safeParse(v).success))throw new MobileApiError("NOT_FOUND","Operation unavailable.",404);
  const context=await createMobileAuthorizationContext(request);
  return mobileSuccess(await readAssignedRentalOperation(context,businessId,operationId),requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
