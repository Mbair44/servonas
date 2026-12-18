import type {SupabaseClient} from "@supabase/supabase-js";
import {ensureRentalBookingJob} from "./rentalBookingJob";
import {sendRentalBookingConfirmationEmail,sendRentalBookingBusinessNotification} from "./communications/rentalBookingEmailService";
import {sendRentalBookingConfirmationSms} from "./communications/rentalBookingConfirmationSms";
import {sendBookingPaymentReceiptEmail} from "./communications/bookingPaymentReceiptEmailService";
import {recordBookingFunnelEvent} from "./bookingFunnel";
import {notifyBookingPayment} from "./mobilePush/bookingPayment";

type Scope={businessId:string;bookingId:string};

export async function deliverMixedCheckoutFulfillment(db:SupabaseClient,scope:Scope){
 const params={p_business:scope.businessId,p_booking:scope.bookingId};
 const lease=await db.rpc("claim_mixed_checkout_fulfillment",params);
 if(lease.error)throw Error("Mixed booking fulfillment could not be claimed.");
 if(!lease.data)return false;
 let ok=false;
 try{
  const {data:booking,error}=await db.from("bookings").select("status,total_cents,amount_paid_cents,customer_id,stripe_payment_intent_id")
   .eq("business_id",scope.businessId).eq("id",scope.bookingId).single();
  if(error||booking?.status!=="confirmed")throw Error("The booking is unavailable for fulfillment.");
  const jobId=await ensureRentalBookingJob(db,scope.bookingId);
  if(booking.amount_paid_cents>0&&booking.stripe_payment_intent_id)await notifyBookingPayment(db,{
   ...scope,reference:booking.stripe_payment_intent_id,amountCents:booking.amount_paid_cents,currency:"USD",
  });
  const common={...scope,customerId:booking.customer_id,bookingTotalCents:booking.total_cents,
   amountPaidCents:booking.amount_paid_cents,currency:"USD",metadata:{payment_mode:booking.amount_paid_cents>0?"stripe":"invoice_later"}};
  const events=booking.amount_paid_cents>0
   ?["booking_completed","booking_confirmed","payment_completed","payment_succeeded"] as const
   :["booking_completed","booking_confirmed"] as const;
  for(const event of events){
   const logged=await recordBookingFunnelEvent(db,{...common,event,eventKey:`${scope.bookingId}:${event}`});
   if(logged.error&&logged.error.code!=="23505")throw Error("Booking conversion could not be recorded.");
  }
  const results=await Promise.all([
   sendRentalBookingConfirmationEmail(scope.bookingId,jobId),
   sendRentalBookingBusinessNotification(scope.bookingId,jobId),
   sendRentalBookingConfirmationSms(scope.bookingId,jobId),
   sendBookingPaymentReceiptEmail(scope.bookingId,jobId),
  ]);
  if(results.some(result=>!result.ok))throw Error("A confirmation or receipt needs delivery review.");
  const {data:undelivered,error:communicationError}=await db.from("job_communication_events").select("id")
   .eq("job_id",jobId).in("template_key",["booking_confirmation","manager_new_booking","payment_receipt"])
   .in("status",["queued","failed"]).limit(1);
  if(communicationError||undelivered?.length)throw Error("A confirmation or receipt has unverified delivery.");
  ok=true;
 }finally{
  const {error}=await db.rpc("finish_mixed_checkout_fulfillment",{...params,p_claim:lease.data,p_ok:ok});
  if(error)throw Error("Mixed booking fulfillment result could not be recorded.");
 }
 return true;
}
