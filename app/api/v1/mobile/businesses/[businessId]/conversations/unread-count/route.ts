import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {requireMobileCustomerMessagingWorkspace} from "@/lib/mobileCustomerMessaging";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{const {businessId}=await params,context=await createMobileAuthorizationContext(request);
 await requireMobileCustomerMessagingWorkspace(context,businessId);
 const {data,error}=await context.supabase.rpc("mobile_customer_unread_count",{p_business_id:businessId});
 if(error||data===null)throw new MobileApiError("SERVICE_UNAVAILABLE","Unread count is unavailable.",503,true);
 return mobileSuccess({count:Number(data)},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
