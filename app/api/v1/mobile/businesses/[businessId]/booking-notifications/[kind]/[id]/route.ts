import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {requireBookingNotificationAccess} from "@/lib/bookingPush/mobileAccess";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import type {MobileBookingNoticeDetail} from "@servonas/shared";
import {isAvailableBookingStatus,projectMobileRentalDetail} from "@/lib/bookingPush/mobileRentalDetail";
export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;kind:string;id:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,kind,id}=await params;
  if(!uuid.test(businessId)||!uuid.test(id)||!["rental","service"].includes(kind))throw new MobileApiError("NOT_FOUND","Booking unavailable.",404);
  const context=await createMobileAuthorizationContext(request);
  const {financial}=await requireBookingNotificationAccess(context,businessId);
  const db=getSupabaseAdmin();if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking details are temporarily unavailable.",503,true);
  const missing=()=>new MobileApiError("NOT_FOUND","Booking unavailable or access has changed.",404);
  if(kind==="service"){
   const {data,error}=await db.from("jobs").select("id,status,is_deleted").eq("business_id",businessId).eq("id",id).maybeSingle();
   if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking details are temporarily unavailable.",503,true);
   if(!data||data.is_deleted||!isAvailableBookingStatus(data.status,"service"))throw missing();
   return mobileSuccess({kind:"service",id} satisfies MobileBookingNoticeDetail,requestId);
  }
  // Select financial columns only for a currently financially authorized tenant role.
  const fields="id,booking_number,status,customer_id,event_start_time,event_end_time,rental_starts_at,rental_ends_at,delivery_address,delivery_city,delivery_state,delivery_zip,job_id"+(financial?",total_cents":"");
  const {data:rawBooking,error}=await db.from("bookings").select(fields).eq("business_id",businessId).eq("id",id).maybeSingle();
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking details are temporarily unavailable.",503,true);
  const booking=rawBooking as unknown as {booking_number:number;status:string;customer_id:string|null;delivery_address:string|null;delivery_city:string|null;delivery_state:string|null;delivery_zip:string|null;rental_starts_at:string|null;rental_ends_at:string|null;job_id:string|null;total_cents?:number}|null;
  if(!booking||!isAvailableBookingStatus(booking.status,"rental"))throw missing();
  const [customer,items,bundle,business]=await Promise.all([
   booking.customer_id?db.from("customers").select("first_name,last_name,company_name").eq("business_id",businessId).eq("id",booking.customer_id).maybeSingle():Promise.resolve({data:null,error:null}),
   db.from("booking_items").select("quantity,rental_date,item_name_snapshot,inventory_items(name,business_id)").eq("booking_id",id),
   db.from("booking_bundle_selections").select("bundle_snapshot,selection_snapshot").eq("business_id",businessId).eq("booking_id",id).maybeSingle(),
   db.from("businesses").select("timezone").eq("id",businessId).maybeSingle(),
  ]);
  if(customer.error||items.error||bundle.error||business.error)throw new MobileApiError("SERVICE_UNAVAILABLE","Booking details are temporarily unavailable.",503,true);
  const detail=projectMobileRentalDetail({id,businessId,booking,financial,customer:customer.data,items:(items.data??[]) as any[],bundle:bundle.data,timezone:business.data?.timezone??null});
  return mobileSuccess(detail,requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
