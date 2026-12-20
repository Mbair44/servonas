import {mobileFinancialDashboardSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,context=await createMobileAuthorizationContext(request);
  const workspace=requireMobileWorkspace(context,businessId);
  if(!["owner","admin"].includes(workspace.membershipRole)||!workspace.availableCapabilities.includes("financial_dashboard"))
   throw new MobileApiError("FORBIDDEN","Financial access is required.",403);
  const {data,error}=await context.supabase.rpc("mobile_dashboard_financials",{p_business_id:businessId});
  if(error?.code==="42501")throw new MobileApiError("FORBIDDEN","Financial access is required.",403);
  const parsed=mobileFinancialDashboardSchema.safeParse(data);
  if(error||!parsed.success)throw new MobileApiError("SERVICE_UNAVAILABLE","Financial data is unavailable.",503,true);
  return mobileSuccess(parsed.data,requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
