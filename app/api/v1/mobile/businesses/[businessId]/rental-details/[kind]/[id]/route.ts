import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {readMobileRentalDetail} from "@/lib/mobileRentalDetail";
export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;kind:string;id:string}>}){
  const requestId=newMobileRequestId();
  try{
    const {businessId,kind,id}=await params;
    if(!uuid.test(businessId)||!uuid.test(id)||(kind!=="booking"&&kind!=="job"))throw new MobileApiError("NOT_FOUND","Booking unavailable.",404);
    const context=await createMobileAuthorizationContext(request);
    const detail=await readMobileRentalDetail(context,businessId,kind,id,new URL(request.url).searchParams.get("scope")==="assigned");
    return mobileSuccess(detail,requestId);
  }catch(error){return handleMobileApiError(error,requestId);}
}
