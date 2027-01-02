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
async function verifyExpiredBookingCheckout(db:ReturnType<typeof getSupabaseAdmin> & {},businessId:string,booking:{id:string;stripe_checkout_session_id:string|null}){
 // An old checkout can outlive the quote deadline. Close it before reopening
 // inventory, and require a terminal unpaid state before allowing a new payment.
 if(booking.stripe_checkout_session_id){
  try{
   const {data:account}=await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",businessId).eq("provider","stripe").maybeSingle();
   if(!account?.provider_account_id)return {error:"Payment account needs review before revival."};
   const {stripeClient}=await import("@/lib/stripeConnect");
   const stripe=stripeClient(),options={stripeAccount:account.provider_account_id};
   let session=await stripe.checkout.sessions.retrieve(booking.stripe_checkout_session_id,{expand:["payment_intent"]},options);
   if(session.metadata?.booking_id!==booking.id||session.metadata?.business_id!==businessId||session.metadata?.payment_kind!=="rental_deposit_request")
    return {error:"The previous checkout requires support review."};
   if(session.status==="open")session=await stripe.checkout.sessions.expire(session.id,{},options);
   session=await stripe.checkout.sessions.retrieve(session.id,{expand:["payment_intent"]},options);
   const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
   if(session.status!=="expired"||session.payment_status!=="unpaid"||(session.payment_intent&&(!intent||!["canceled","requires_payment_method"].includes(intent.status))))
    return {error:"The previous payment requires review before revival."};
  }catch{return {error:"Could not verify the previous checkout. Please retry or contact support."};}
 }
 return null;
}

export async function reviveExpiredBooking(slug:string,jobId:string):Promise<{error?:string;ok?:boolean}>{
 const {business,user}=await requireFinancialWorkspace(slug);
 const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");
 const {data:booking,error}=await db.from("bookings").select("id,status,stripe_checkout_session_id").eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(error||!booking||booking.status!=="expired")return {error:"This booking is no longer expired. Refresh the page."};
 const checkoutError=await verifyExpiredBookingCheckout(db,business.id,booking);
 if(checkoutError)return checkoutError;
 const result=await db.rpc("revive_expired_assisted_booking",{p_business:business.id,p_job:jobId,p_actor:user.id});
 if(result.error)return {error:result.error.code==="P0001"?result.error.message:"Unable to revive this booking. Please retry."};
 const {revalidatePath}=await import("next/cache");
 revalidatePath(`/app/${slug}/jobs/${jobId}`);
 return {ok:true};
}

export async function extendBookingHold(slug:string,jobId:string,localExpiry:string){
 const {business,user}=await requireFinancialWorkspace(slug);
 const db=getSupabaseAdmin();if(!db)return {error:"Booking storage is unavailable."};
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localExpiry))return {error:"Choose a valid expiry."};
 const {zonedDateTimeToUtc,formatBusinessLocalInput}=await import("@/lib/bookingTime");
 const deadline=zonedDateTimeToUtc(localExpiry.slice(0,10),localExpiry.slice(11),business.timezone||"America/Phoenix");
 if(!Number.isFinite(deadline.getTime())||formatBusinessLocalInput(deadline.toISOString(),business.timezone||"America/Phoenix")!==localExpiry||deadline.getTime()<=Date.now())
  return {error:"Choose a valid future expiry in the business time zone."};
 const {data:b,error}=await db.from("bookings").select("id,status,deposit_cents,amount_paid_cents,rental_ends_at,payment_reconciliation_status,stripe_checkout_session_id")
  .eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(error||!b||!["pending_payment","expired"].includes(b.status)||Number(b.amount_paid_cents??0)!==0||b.payment_reconciliation_status!=="clear")
  return {error:"This booking requires payment review."};
 if(!b.rental_ends_at||deadline.getTime()>Date.parse(b.rental_ends_at))return {error:"Expiry must be within the rental period."};
 if(b.status==="expired"){const checkoutError=await verifyExpiredBookingCheckout(db,business.id,b);if(checkoutError)return checkoutError;}
 const result=await db.rpc("extend_assisted_booking_hold",{p_business:business.id,p_job:jobId,p_actor:user.id,p_deadline:deadline.toISOString()});
 if(result.error)return {error:result.error.code==="P0001"?result.error.message:"Unable to extend the hold."};
 const {revalidatePath}=await import("next/cache");revalidatePath(`/app/${slug}/jobs/${jobId}`);return {ok:true};
}

export async function resolveBookingDeposit(slug:string,jobId:string){
 const {business}=await requireFinancialWorkspace(slug);
 const db=getSupabaseAdmin();if(!db)return {error:"Booking storage is unavailable."};
 const {data:b,error}=await db.from("bookings").select("id,status,deposit_cents,amount_paid_cents,payment_reconciliation_status")
  .eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(error||!b||b.status!=="pending_payment"||b.payment_reconciliation_status!=="clear")
  return {error:"This booking requires payment review before resolving the checkout."};
 const {data:account}=await db.from("business_payment_accounts").select("provider_account_id,charges_enabled,onboarding_status,payouts_enabled")
  .eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(!account?.provider_account_id||!account.charges_enabled||!account.payouts_enabled||account.onboarding_status!=="complete")
  return {error:"Stripe account is unavailable."};
 try{
  const {stripeClient}=await import("@/lib/stripeConnect");
  const {supersedeRentalDepositCheckout}=await import("@/lib/communications/supersedeRentalDepositCheckout");
  await supersedeRentalDepositCheckout(db,stripeClient(),{businessId:business.id,bookingId:b.id,account:account.provider_account_id,amount:Number(b.deposit_cents)-Number(b.amount_paid_cents??0)});
  const {revalidatePath}=await import("next/cache");revalidatePath(`/app/${slug}/jobs/${jobId}`);
  return {ok:true};
 }catch(e){return {error:e instanceof Error?e.message:"Checkout requires review."};}
}

/** Close an abandoned customer balance checkout before a staff card charge. */
export async function expireUnpaidBalanceCheckout(slug:string,jobId:string):Promise<{ok?:boolean;error?:string}>{
 const {business,user}=await requireFinancialWorkspace(slug);
 const db=getSupabaseAdmin();if(!db)return {error:"Booking storage is unavailable."};
 const {data:booking,error:bookingError}=await db.from("bookings")
  .select("id,status,balance_due_cents,payment_reconciliation_status")
  .eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(bookingError||!booking||!["confirmed","paid","completed"].includes(booking.status)||
    booking.payment_reconciliation_status!=="clear"||Number(booking.balance_due_cents)<=0)
  return {error:"This booking requires payment review."};
 const {data:claim,error:claimError}=await db.from("p0_booking_checkout_claims")
  .select("id,session_id,amount_cents").eq("business_id",business.id).eq("booking_id",booking.id)
  .eq("status","active").maybeSingle();
 if(claimError||!claim?.session_id||Number(claim.amount_cents)!==Number(booking.balance_due_cents))
  return {error:"The active checkout requires payment review."};
 const {data:account,error:accountError}=await db.from("business_payment_accounts")
  .select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(accountError||!account?.provider_account_id)return {error:"Stripe account is unavailable."};
 try{
  const [{stripeClient},{isVerifiedUnpaidBalanceCheckout}]=await Promise.all([
   import("@/lib/stripeConnect"),import("@/lib/bookingManage/expireBalanceCheckout")]);
  const stripe=stripeClient(),options={stripeAccount:account.provider_account_id};
  const identity={sessionId:claim.session_id,bookingId:booking.id,businessId:business.id,amountCents:Number(claim.amount_cents)};
  let session=await stripe.checkout.sessions.retrieve(claim.session_id,{expand:["payment_intent"]},options);
  if(!isVerifiedUnpaidBalanceCheckout(session,identity))return {error:"This checkout is no longer safely cancelable. Review its payment status."};
  if(session.status==="open")await stripe.checkout.sessions.expire(session.id,{},options);
  session=await stripe.checkout.sessions.retrieve(claim.session_id,{expand:["payment_intent"]},options);
  if(!isVerifiedUnpaidBalanceCheckout(session,identity,true))return {error:"The checkout requires payment review before its lock can be cleared."};
  const {data:closed,error:closeError}=await db.from("p0_booking_checkout_claims")
   .update({status:"expired",updated_at:new Date().toISOString()}).eq("id",claim.id)
   .eq("business_id",business.id).eq("booking_id",booking.id).eq("session_id",claim.session_id)
   .eq("status","active").select("id").maybeSingle();
  if(closeError)return {error:"Stripe checkout expired, but its booking lock needs support review."};
  if(!closed){
   const {data:current}=await db.from("p0_booking_checkout_claims").select("status").eq("id",claim.id).maybeSingle();
   if(current?.status!=="expired")return {error:"The checkout status changed. Review payment before charging."};
  }
  await db.from("booking_change_audit").insert({booking_id:booking.id,business_id:business.id,
   change_source:"staff",change_type:"balance_checkout_expired",
   new_values:{actor_user_id:user.id,checkout_session_id:claim.session_id,amount_cents:claim.amount_cents}});
  const {revalidatePath}=await import("next/cache");revalidatePath(`/app/${slug}/jobs/${jobId}`);
  return {ok:true};
 }catch(error){
  console.error("Balance checkout expiration failed",{businessId:business.id,bookingId:booking.id,error});
  return {error:"Could not verify and expire this checkout. Please retry or contact support."};
 }
}
