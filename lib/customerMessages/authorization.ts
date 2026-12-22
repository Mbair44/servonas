import {assertCanAccess} from "../entitlements/service";
import {canAccessCustomerMessaging} from "../mobileConversationAccess";
import {requireWorkspace} from "../workspace";

export async function requireCustomerMessagingWorkspace(slug:string){
 const context=await requireWorkspace(slug);
 if(!canAccessCustomerMessaging(context.role))throw new Error("Office messaging access is required.");
 await assertCanAccess(context.supabase,context.business.id,"sms_messaging");
 const {data,error}=await context.supabase.rpc("can_access_customer_messaging",{p_business_id:context.business.id});
 if(error||data!==true)throw new Error("Customer messaging access is unavailable.");
 return context;
}
