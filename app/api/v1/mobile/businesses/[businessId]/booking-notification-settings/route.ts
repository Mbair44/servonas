import {parsePersonalBookingSettings,personalBookingSettingsRpc} from "@/lib/bookingPush/mobileSettings";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
export const dynamic="force-dynamic";
type Params={params:Promise<{businessId:string}>};
async function access(request:Request,businessId:string){
 const context=await createMobileAuthorizationContext(request);
 const workspace=requireMobileWorkspace(context,businessId);
 if(!["owner","admin","manager"].includes(workspace.membershipRole))throw new MobileApiError("FORBIDDEN","Settings unavailable.",403);
 return context;
}
async function read(context:Awaited<ReturnType<typeof access>>,businessId:string){
 const {data,error}=await context.supabase.rpc("get_booking_notification_settings",{p_business:businessId,p_user:context.user.id});
 const row=Array.isArray(data)?data[0]:data;
 if(error||!row)throw new MobileApiError("FORBIDDEN","Settings unavailable.",403);
 return {receiveNewBookings:row.receive_new_booking_notifications===true,managerEnabled:row.manager_enabled===true,privacyMode:row.privacy_mode===true};
}
export async function GET(request:Request,{params}:Params){
 const id=newMobileRequestId();try{const {businessId}=await params;return mobileSuccess(await read(await access(request,businessId),businessId),id);}catch(error){return handleMobileApiError(error,id);}
}
export async function PUT(request:Request,{params}:Params){
 const id=newMobileRequestId();try{
  const {businessId}=await params,context=await access(request,businessId);
  const input=parsePersonalBookingSettings(await request.json().catch(()=>null));
  if(!input)throw new MobileApiError("VALIDATION_FAILED","Invalid notification settings.",400);
  const {error}=await context.supabase.rpc("set_booking_notification_settings",personalBookingSettingsRpc(businessId,context.user.id,input));
  if(error)throw new MobileApiError("FORBIDDEN","Settings could not be saved.",403);
  return mobileSuccess(await read(context,businessId),id);
 }catch(error){return handleMobileApiError(error,id);}
}
export const POST=PUT;
