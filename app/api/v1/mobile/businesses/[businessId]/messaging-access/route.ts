import {capabilityUpgrade} from "@servonas/shared";
import {getCapabilityAccess} from "@/lib/entitlements/service";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileMessagingWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,context=await createMobileAuthorizationContext(request);
  requireMobileMessagingWorkspace(context,businessId);
  const access=await getCapabilityAccess(context.supabase,businessId,"sms_messaging");
  if(access.reason==="evaluation_failed")throw new MobileApiError("SERVICE_UNAVAILABLE","Plan access could not be verified. Please try again.",503,true);
  return mobileSuccess({smsAllowed:access.allowed,upgradeMessage:access.reason==="capability_not_included"?capabilityUpgrade("sms_messaging")!.message:null},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
