import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {requireMobileCustomerMessagingWorkspace} from "@/lib/mobileCustomerMessaging";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{const {businessId}=await params,context=await createMobileAuthorizationContext(request);
 await requireMobileCustomerMessagingWorkspace(context,businessId);
 const customerId=new URL(request.url).searchParams.get("customerId")??"";
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerId))throw new MobileApiError("VALIDATION_FAILED","Invalid customer.",400);
 const {data,error}=await context.supabase.from("bookings").select("id,booking_number").eq("business_id",businessId)
  .eq("customer_id",customerId).order("created_at",{ascending:false}).limit(10);
 if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Bookings are unavailable.",503,true);
 return mobileSuccess({items:(data??[]).map(b=>({id:b.id,number:Number(b.booking_number)}))},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
