import {newMobileRequestId,MobileApiError} from "@/lib/mobileApi";
import {handleMobileApiError,mobileError,mobileSuccess} from "@/lib/mobileApiResponse";
import {recordMobilePunch} from "@/lib/mobilePunch";
export async function POST(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const id=newMobileRequestId();
 try{const {businessId}=await params;return mobileSuccess(await recordMobilePunch(request,businessId,"out"),id);}
 catch(error){return handleMobileApiError(error,id);}
}
const unsupported=()=>mobileError(new MobileApiError("NOT_FOUND","This method is not supported.",405),newMobileRequestId(),{headers:{allow:"POST"}});
export const GET=unsupported;
