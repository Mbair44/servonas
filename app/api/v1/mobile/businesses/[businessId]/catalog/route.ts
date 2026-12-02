import {mobileCatalogDataSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,newMobileRequestId,requireMobileMessagingWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {loadMobileBookingCatalog} from "@/lib/mobileBookingCatalog";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();try{const {businessId}=await params,context=await createMobileAuthorizationContext(request),workspace=requireMobileMessagingWorkspace(context,businessId),catalog=await loadMobileBookingCatalog(context.supabase,businessId);return mobileSuccess(mobileCatalogDataSchema.parse({workspace,...catalog}),requestId);}catch(error){return handleMobileApiError(error,requestId);}
}
