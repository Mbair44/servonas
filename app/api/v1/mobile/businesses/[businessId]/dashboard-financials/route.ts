import {createMobileAuthorizationContext,newMobileRequestId} from "@/lib/mobileApi";
import {readMobileFinancialDashboard} from "@/lib/mobileFinancialAccess";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,context=await createMobileAuthorizationContext(request);
  return mobileSuccess(await readMobileFinancialDashboard(context,businessId),requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
