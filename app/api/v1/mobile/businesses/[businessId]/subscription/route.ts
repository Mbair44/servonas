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
  const {data:subscription,error}=await context.supabase.from("business_platform_subscriptions").select("status").eq("business_id",businessId).maybeSingle();
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Billing status is unavailable.",503,true);
  return mobileSuccess({billingStatus:subscription?.status??null,plan:summary.name,status:summary.effectiveStatus,complimentary:summary.complimentary??false,complimentaryEndsAt:summary.complimentaryEndsAt??null,limits:summary.limits},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
