import {assertLegacyBookingChange} from "@/lib/rentalBookingPresentation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {ensureRentalDepositCheckout,DepositCheckoutError} from "@/lib/communications/rentalDepositCheckout";
import {sendTenantTwilioMessage} from "@/lib/twilio/messageUsage";
import {rentalEmailDeliveryIsLive} from "@/lib/emailDeliveryMode";
import {createAdditionalBookingPaymentRequestToken} from "@/lib/bookingManage/tokens";
import {resolveSmsConsent} from "@/lib/communications/smsConsentResolution";

const first=<T,>(value:T|T[]|null)=>Array.isArray(value)?value[0]??null:value;
const money=(cents:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
export const rentalPaymentRequestSmsBody=(businessName:string,depositCents:number,url:string)=>`🎉 ${businessName}: Your rental is almost booked! Pay your ${money(depositCents)} deposit here to lock it in: ${url}\n\nQuestions? Just reply to this text. Reply STOP to opt out.`;
export type RentalPaymentRequestResult={url:string;expiresAt:string|null;phone:string|null;paymentLinkCreated:true;smsAttempted:boolean;smsAccepted:boolean;smsMessageSid:string|null;smsStatus:"accepted"|"skipped"|"failed";smsFailureReason:string|null;emailAttempted:boolean;emailAccepted:boolean;emailFailureReason:string|null;smsSent:boolean;emailSent:boolean};

/** Creates a customer-facing Checkout Session. Staff never receive card details. */
export async function createRentalDepositPaymentRequest(bookingId:string,input:{neverExpires?:boolean}={}){
 const db=getSupabaseAdmin();if(!db)throw new Error("Supabase is unavailable.");
 const {data:booking,error}=await db.from("bookings").select("id,business_id,customer_id,job_id,booking_number,status,deposit_cents,amount_paid_cents,total_cents,discount_cents,stripe_checkout_session_id,payment_request_expires_at,payment_request_never_expires,sms_consent,customers(email,phone_normalized,sms_consent_status),businesses!bookings_business_id_fkey(name,email)").eq("id",bookingId).maybeSingle();
 if(error||!booking||!booking.job_id)throw new Error("Booking details are unavailable.");
 await assertLegacyBookingChange(db,booking.business_id,booking.id);
 if(booking.status!=="pending_payment")throw new DepositCheckoutError("booking_changed","This booking is no longer awaiting a deposit. Refresh the booking.");
 const depositCents=Math.max(0,Number(booking.deposit_cents)-Number(booking.amount_paid_cents??0));if(!depositCents)throw new DepositCheckoutError("deposit_paid","This booking has no deposit due. Refresh the booking.");
 const {data:account}=await db.from("business_payment_accounts").select("provider_account_id,charges_enabled,onboarding_status,payouts_enabled").eq("business_id",booking.business_id).eq("provider","stripe").maybeSingle();
 if(!account?.provider_account_id||!account.charges_enabled||account.onboarding_status!=="complete"||!account.payouts_enabled)throw new DepositCheckoutError("connect_unavailable","Stripe payments are unavailable. Check the business payment account settings.");
 const site=(process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000").replace(/\/$/,"");
 const customer=first(booking.customers),business=first(booking.businesses),neverExpires=input.neverExpires===true;
 const priorDeadline=booking.payment_request_expires_at?new Date(booking.payment_request_expires_at):null;
 const priorRequestIsUsable=!neverExpires&&!booking.payment_request_never_expires&&Boolean(priorDeadline&&priorDeadline.getTime()>Date.now());
 const deadline=neverExpires?null:(priorRequestIsUsable?priorDeadline!:new Date(Date.now()+24*60*60*1000));
 let session;
 try{session=await ensureRentalDepositCheckout(db,stripeClient(),booking,account.provider_account_id,{deadline,site,customerEmail:customer?.email});}
 catch(error){
  if(error instanceof DepositCheckoutError)throw error;
  throw new DepositCheckoutError("checkout_unavailable","The payment link could not be prepared. Retry shortly or contact support.");
 }
 const token=await createAdditionalBookingPaymentRequestToken(booking.id,booking.business_id,deadline),paymentUrl=`${site}/manage-booking/${token}`;
 let smsAllowed=false,smsFailureReason:string|null=null;
 try{
  const decision=customer?.phone_normalized?await resolveSmsConsent(db,{businessId:booking.business_id,customerId:booking.customer_id,bookingId:booking.id,phone:customer.phone_normalized}):null;
  smsAllowed=decision?.allowed===true;
  if(!smsAllowed)smsFailureReason=!customer?.phone_normalized?"Missing customers.phone_normalized.":
   decision?.reason==="opted_out"?"Customer has opted out of SMS.":
   decision?.reason==="invalid_phone"?"Invalid customers.phone_normalized.":
   decision?.reason==="customer_mismatch"?"Consent customer identity does not match the booking customer.":
   "Missing express customer_sms_consents.status or booking SMS consent evidence.";
 }catch{smsFailureReason="Could not verify customer_sms_consents or customer contact channels.";}
 const eventKey=`deposit-request:${session.id}:${Date.now()}`;
 let smsAttempted=false,smsAccepted=false,smsMessageSid:string|null=null,smsStatus:"accepted"|"skipped"|"failed"="skipped",emailAttempted=false,emailAccepted=false,emailFailureReason:string|null=customer?.email?null:"No customer email address.";
 if(smsAllowed){smsFailureReason=null;const {data:event,error:eventError}=await db.from("job_communication_events").insert({job_id:booking.job_id,channel:"sms",template_key:"payment_request",event_key:eventKey,recipient_phone:customer!.phone_normalized,status:"queued"}).select("id").single();if(eventError||!event){smsStatus="failed";smsFailureReason="SMS communication could not be recorded.";}else{smsAttempted=true;try{const sent=await sendTenantTwilioMessage({businessId:booking.business_id,to:customer!.phone_normalized!,customerId:booking.customer_id,bookingId:booking.id,body:rentalPaymentRequestSmsBody(business?.name||"Your rental business",depositCents,paymentUrl),sourceType:"rental_payment_request",sourceId:event.id});smsAccepted=true;smsStatus="accepted";smsMessageSid=sent.sid;await db.from("job_communication_events").update({status:"sent",provider_message_id:sent.sid,sent_at:new Date().toISOString()}).eq("id",event.id);}catch(sendError){const acceptedSid=typeof sendError==="object"&&sendError!==null&&"messageSid" in sendError&&typeof (sendError as {messageSid?:unknown}).messageSid==="string"?(sendError as {messageSid:string}).messageSid:null;smsMessageSid=acceptedSid;if(acceptedSid){smsAccepted=true;smsStatus="accepted";smsFailureReason="Twilio accepted the message; delivery status will reconcile shortly.";await db.from("job_communication_events").update({status:"sent",provider_message_id:acceptedSid,sent_at:new Date().toISOString()}).eq("id",event.id);}else{smsStatus="failed";smsFailureReason=(sendError instanceof Error?sendError.message:"SMS send failed").slice(0,1000);await db.from("job_communication_events").update({status:"failed",error_message:smsFailureReason}).eq("id",event.id);}}}}
 if(customer?.email){const {data:event,error:eventError}=await db.from("job_communication_events").insert({job_id:booking.job_id,channel:"email",template_key:"payment_request",event_key:eventKey,recipient_email:customer.email,status:rentalEmailDeliveryIsLive()?"queued":"stubbed"}).select("id").single();if(eventError||!event)emailFailureReason="Email communication could not be recorded.";else if(rentalEmailDeliveryIsLive()&&process.env.RESEND_API_KEY&&process.env.EMAIL_FROM)try{emailAttempted=true;const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[customer.email],reply_to:business?.email||undefined,subject:`Pay your deposit for booking #${booking.booking_number}`,text:`${business?.name||"Your rental business"}: pay your required ${money(depositCents)} deposit securely: ${paymentUrl}`})});if(!response.ok)throw new Error(`Email provider HTTP ${response.status}`);await db.from("job_communication_events").update({status:"sent",sent_at:new Date().toISOString()}).eq("id",event.id);emailAccepted=true;emailFailureReason=null;}catch(sendError){emailFailureReason=(sendError instanceof Error?sendError.message:"Email send failed").slice(0,1000);await db.from("job_communication_events").update({status:"failed",error_message:emailFailureReason}).eq("id",event.id);}else emailFailureReason="Email delivery is not configured.";}
 return {url:paymentUrl,expiresAt:deadline?.toISOString()??null,phone:customer?.phone_normalized??null,paymentLinkCreated:true,smsAttempted,smsAccepted,smsMessageSid,smsStatus,smsFailureReason,emailAttempted,emailAccepted,emailFailureReason,smsSent:smsAccepted,emailSent:emailAccepted} satisfies RentalPaymentRequestResult;
}
