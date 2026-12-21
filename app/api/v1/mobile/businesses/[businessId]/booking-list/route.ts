import {createMobileAuthorizationContext,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {parseBookingListFilters,readMobileBookingList} from "@/lib/mobileBookingList";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
  const requestId=newMobileRequestId();
  try{
    const {businessId}=await params;
    const context=await createMobileAuthorizationContext(request);
    const workspace=requireMobileWorkspace(context,businessId);
    const filters=parseBookingListFilters(new URL(request.url).searchParams);
    return mobileSuccess(await readMobileBookingList(context,workspace,filters),requestId);
  }catch(error){return handleMobileApiError(error,requestId);}
}
