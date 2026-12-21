import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileError,mobileSuccess} from "@/lib/mobileApiResponse";
import {readDashboardTechniciansClockedIn} from "@/lib/dashboardTechnicianCount";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,context=await createMobileAuthorizationContext(request);
  const workspace=requireMobileWorkspace(context,businessId);
  const result=await readDashboardTechniciansClockedIn(context.supabase,businessId,workspace.membershipRole);
  if(result.status==="forbidden")throw new MobileApiError("FORBIDDEN","Workforce access is required.",403);
  if(result.status!=="ok")throw new MobileApiError("SERVICE_UNAVAILABLE","Technician count is unavailable.",503,true);
  return mobileSuccess({techniciansClockedIn:result.count},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
const unsupported=()=>mobileError(new MobileApiError("NOT_FOUND","This method is not supported.",405),newMobileRequestId(),{headers:{allow:"GET"}});
export const POST=unsupported;export const PUT=unsupported;export const PATCH=unsupported;export const DELETE=unsupported;
