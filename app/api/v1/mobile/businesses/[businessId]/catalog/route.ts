import {mobileCatalogDataSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,newMobileRequestId,requireMobileMessagingWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {loadMobileBookingCatalog} from "@/lib/mobileBookingCatalog";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();try{const {businessId}=await params,context=await createMobileAuthorizationContext(request),workspace=requireMobileMessagingWorkspace(context,businessId),catalog=await loadMobileBookingCatalog(context.supabase,businessId);
 const data=mobileCatalogDataSchema.parse({workspace,...catalog});
 // Earlier native clients strictly validate the original catalog shape.
 if(new URL(request.url).searchParams.get("includeAddons")!=="1"){
  const {addons: _addons,...legacy}=data;
  return mobileSuccess(legacy,requestId);
 }
 return mobileSuccess(data,requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
