import {mobileFinancialDashboardSchema} from "@servonas/shared";
import {MobileApiError,requireMobileWorkspace,type MobileAuthorizationContext} from "./mobileApi";

/** The workspace context is rebuilt from the verified session for each request. */
export async function readMobileFinancialDashboard(context:MobileAuthorizationContext,businessId:string){
  const workspace=requireMobileWorkspace(context,businessId);
  if(!workspace.availableCapabilities.includes("financial_dashboard"))
    throw new MobileApiError("FORBIDDEN","Financial access is required.",403);
  const {data,error}=await context.supabase.rpc("mobile_dashboard_financials",{p_business_id:businessId});
  if(error?.code==="42501")throw new MobileApiError("FORBIDDEN","Financial access is required.",403);
  const parsed=mobileFinancialDashboardSchema.safeParse(data);
  if(error||!parsed.success)throw new MobileApiError("SERVICE_UNAVAILABLE","Financial data is unavailable.",503,true);
  return parsed.data;
}
