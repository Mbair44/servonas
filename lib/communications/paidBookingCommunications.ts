import {createBusinessNotification} from "@/lib/businessNotifications";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {sendRentalBookingConfirmationEmail,sendRentalBookingBusinessNotification} from "./rentalBookingEmailService";
import {sendBookingPaymentReceiptEmail} from "./bookingPaymentReceiptEmailService";
import {sendRentalBookingConfirmationSms} from "./rentalBookingConfirmationSms";

import {bookingCommunicationKinds,type BookingCommunicationKind} from "./bookingCommunicationKinds";

/** Deliver independently so a single provider failure cannot suppress the other channels. */
export async function deliverPaidBookingCommunications(input:{
 businessId:string; bookingId:string; jobId:string; businessSlug?:string|null;
 kinds?:readonly BookingCommunicationKind[];
}) {
 const {businessId,bookingId,jobId}=input;
 const senders={
  customer_email:()=>sendRentalBookingConfirmationEmail(bookingId,jobId),
  business_email:()=>sendRentalBookingBusinessNotification(bookingId,jobId),
  receipt:()=>sendBookingPaymentReceiptEmail(bookingId,jobId),
  sms:()=>sendRentalBookingConfirmationSms(bookingId,jobId),
 };
 const results=await Promise.all((input.kinds??bookingCommunicationKinds).map(async kind=>{
  try { const result=await senders[kind](); return {kind,ok:result.ok}; }
  catch { return {kind,ok:false}; }
 }));
 const failed=results.filter(result=>!result.ok).map(result=>result.kind);
 const db=getSupabaseAdmin();
 if(failed.length && db){
  try {
   await createBusinessNotification({
    businessId,type:"paid_booking_communications_failed",category:"system",
    title:"Paid booking communications need review",
    body:"Payment and booking are recorded. Review communication delivery before resending. Do not charge the customer again.",
    priority:"urgent",actionLabel:"Review job",
    actionUrl:input.businessSlug?`/app/${input.businessSlug}/jobs/${jobId}`:null,
    externalResourceId:bookingId,dedupeKey:`paid-booking-communications:${bookingId}`,
    metadata:{bookingId,jobId,failed},
   },db);
  } catch { console.error("Paid booking communication alert could not be saved",{businessId,bookingId,jobId,failed}); }
 }
 if(failed.length)console.error("Paid booking communications incomplete",{businessId,bookingId,jobId,failed});
 return results;
}
