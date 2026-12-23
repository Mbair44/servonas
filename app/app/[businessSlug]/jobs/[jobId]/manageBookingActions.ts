"use server";
import {authorizedManageBooking,issueStaffManageLink} from "@/lib/bookingManage/staffLink";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {requireWorkspace} from "@/lib/workspace";import {canManageCustomers} from "@/lib/access";import {revokeBookingManageToken} from "@/lib/bookingManage/tokens";import {createRentalDepositPaymentRequest} from "@/lib/communications/rentalPaymentRequest";import {DepositCheckoutError} from "@/lib/communications/rentalDepositCheckout";import {applyAssistedBookingAttribution,type AssistedAttribution} from "@/lib/assistedBookingAttribution";
export async function manageBookingLink(slug:string,jobId:string,action:"generate"|"regenerate"|"revoke"|"copy"|"resend"){
 const {supabase,business,role,user}=await requireWorkspace(slug);
 if(!canManageCustomers(role))throw new Error("Not authorized");
 if(!["generate","regenerate","revoke","copy","resend"].includes(action))throw new Error("Invalid action");
 const booking=await authorizedManageBooking(supabase,business.id,jobId,role);
 if(action==="revoke"){
  await revokeBookingManageToken(booking.id,business.id);
  await supabase.from("booking_change_audit").insert({booking_id:booking.id,business_id:business.id,change_source:"staff",change_type:"manage_link_revoked",new_values:{actor_user_id:user.id}});
  return {ok:true};
 }
 // Plaintext tokens are never stored. Each requested link can coexist with
 // existing links; only an explicit regeneration revokes earlier links.
 const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");
 const token=await issueStaffManageLink(db,booking.id,business.id,action==="regenerate");
 await supabase.from("booking_change_audit").insert({booking_id:booking.id,business_id:business.id,change_source:"staff",change_type:`manage_link_${action}`,new_values:{actor_user_id:user.id}});
 return {ok:true,url:`${(process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000").replace(/\/$/,"")}/manage-booking/${token}`};
}
export async function sendRentalDepositPaymentRequest(slug:string,jobId:string,attribution?:AssistedAttribution,neverExpires=false){const {supabase,business,role,user}=await requireWorkspace(slug);if(!canManageCustomers(role))throw new Error("Not authorized");const {data:booking}=await supabase.from("bookings").select("id").eq("business_id",business.id).eq("job_id",jobId).maybeSingle();if(!booking)throw new Error("Booking not found");if(attribution)await applyAssistedBookingAttribution(supabase,{businessId:business.id,bookingId:booking.id,attribution});let result;
try{result=await createRentalDepositPaymentRequest(booking.id,{neverExpires});}
catch(error){if(error instanceof DepositCheckoutError)return {error:error.message,code:error.code};throw error;}await supabase.from("booking_change_audit").insert({booking_id:booking.id,business_id:business.id,change_source:"staff",change_type:"deposit_payment_request_sent",new_values:{actor_user_id:user.id,sms_sent:result.smsSent,email_sent:result.emailSent,expires_at:result.expiresAt,never_expires:neverExpires}});return result;}
