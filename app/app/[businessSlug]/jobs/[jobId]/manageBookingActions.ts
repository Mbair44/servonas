"use server";
import {authorizedManageBooking,issueStaffManageLink} from "@/lib/bookingManage/staffLink";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {requireFinancialWorkspace} from "@/lib/workspace";import {canManageCustomers} from "@/lib/access";import {revokeBookingManageToken} from "@/lib/bookingManage/tokens";import {createRentalDepositPaymentRequest} from "@/lib/communications/rentalPaymentRequest";import {DepositCheckoutError} from "@/lib/communications/rentalDepositCheckout";import {applyAssistedBookingAttribution,type AssistedAttribution} from "@/lib/assistedBookingAttribution";
export async function manageBookingLink(slug:string,jobId:string,action:"generate"|"regenerate"|"revoke"|"copy"|"resend"){
 const {supabase,business,role,user}=await requireFinancialWorkspace(slug);

 if(!["generate","regenerate","revoke","copy","resend"].includes(action))throw new Error("Invalid action");
 const booking=await authorizedManageBooking(supabase,business.id,jobId,role==="financial_manager"?"manager":role);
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
export async function sendRentalDepositPaymentRequest(slug:string,jobId:string,attribution?:AssistedAttribution,neverExpires=false){const {supabase,business,role,user}=await requireFinancialWorkspace(slug);const {data:booking}=await supabase.from("bookings").select("id").eq("business_id",business.id).eq("job_id",jobId).maybeSingle();if(!booking)throw new Error("Booking not found");if(attribution)await applyAssistedBookingAttribution(supabase,{businessId:business.id,bookingId:booking.id,attribution});let result;
try{result=await createRentalDepositPaymentRequest(booking.id,{neverExpires});}
catch(error){if(error instanceof DepositCheckoutError)return {error:error.message,code:error.code};throw error;}await supabase.from("booking_change_audit").insert({booking_id:booking.id,business_id:business.id,change_source:"staff",change_type:"deposit_payment_request_sent",new_values:{actor_user_id:user.id,sms_sent:result.smsSent,email_sent:result.emailSent,expires_at:result.expiresAt,never_expires:neverExpires}});return result;}

/** Reopen the same unpaid staff quote and its existing customer links. */
export async function reviveExpiredBooking(slug:string,jobId:string){
 const {business,user}=await requireFinancialWorkspace(slug);
 const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");
 const {data:booking,error}=await db.from("bookings").select("id,status,stripe_checkout_session_id").eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(error||!booking||booking.status!=="expired")return {error:"This booking is no longer expired. Refresh the page."};
 // An old checkout can outlive the quote deadline. Close it before reopening
 // inventory, and require a terminal unpaid state before allowing a new payment.
 if(booking.stripe_checkout_session_id){
  try{
   const {data:account}=await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
   if(!account?.provider_account_id)return {error:"Payment account needs review before revival."};
   const {stripeClient}=await import("@/lib/stripeConnect");
   const stripe=stripeClient(),options={stripeAccount:account.provider_account_id};
   let session=await stripe.checkout.sessions.retrieve(booking.stripe_checkout_session_id,{expand:["payment_intent"]},options);
   if(session.metadata?.booking_id!==booking.id||session.metadata?.business_id!==business.id||session.metadata?.payment_kind!=="rental_deposit_request")
    return {error:"The previous checkout requires support review."};
   if(session.status==="open")session=await stripe.checkout.sessions.expire(session.id,{},options);
   session=await stripe.checkout.sessions.retrieve(session.id,{expand:["payment_intent"]},options);
   const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
   if(session.status!=="expired"||session.payment_status!=="unpaid"||(session.payment_intent&&(!intent||!["canceled","requires_payment_method"].includes(intent.status))))
    return {error:"The previous payment requires review before revival."};
  }catch{return {error:"Could not verify the previous checkout. Please retry or contact support."};}
 }
 const result=await db.rpc("revive_expired_assisted_booking",{p_business:business.id,p_job:jobId,p_actor:user.id});
 if(result.error)return {error:result.error.code==="P0001"?result.error.message:"Unable to revive this booking. Please retry."};
 const {revalidatePath}=await import("next/cache");
 revalidatePath(`/app/${slug}/jobs/${jobId}`);
 return {ok:true};
}
