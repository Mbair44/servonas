import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {getEntitlementSummary} from "@/lib/entitlements/service";

export const dynamic="force-dynamic";

export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params;
  const context=await createMobileAuthorizationContext(request);
  const workspace=requireMobileWorkspace(context,businessId);
  if(!["owner","admin"].includes(workspace.membershipRole))
   throw new MobileApiError("FORBIDDEN","Billing access is required.",403);
  const summary=await getEntitlementSummary(context.supabase,businessId);
  return mobileSuccess({plan:summary.name,status:summary.effectiveStatus},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
