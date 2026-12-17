import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { canManageFinancials } from "@/lib/access";
import { MobileApiError, requireMobileWorkspace, type MobileAuthorizationContext } from "@/lib/mobileApi";

/** Resolve current tenant authority through the same protected settings RPC. */
export async function requireBookingNotificationAccess(context:MobileAuthorizationContext,businessId:string){
 const workspace=requireMobileWorkspace(context,businessId);
 if(!["owner","admin","manager"].includes(workspace.membershipRole))
  throw new MobileApiError("FORBIDDEN","Booking access is unavailable.",403);
 const admin=getSupabaseAdmin();
 if(!admin)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking access is temporarily unavailable.",503,true);
 const authority=await admin.rpc("booking_notification_workspace_role",{p_business:businessId,p_user:context.user.id});
 const role=authority.data as string|null;
 if(authority.error||!["owner","admin","manager"].includes(role??""))throw new MobileApiError("FORBIDDEN","Booking access is unavailable.",403);
 const {data,error}=await context.supabase.rpc("get_booking_notification_settings",{p_business:businessId,p_user:context.user.id});
 const settings=Array.isArray(data)?data[0]:data;
 if(error||!settings||(role==="manager"&&settings.manager_enabled!==true))
  throw new MobileApiError("FORBIDDEN","Booking access is unavailable.",403);
 return {workspace,settings,financial:canManageFinancials(role)};
}
