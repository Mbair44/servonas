import {resolveCurrentSmsConsent, type SmsConsentStatus} from "@/lib/smsConsent";
import {bookingCommunicationKinds, type BookingCommunicationKind} from "./bookingCommunicationKinds";

type Event = {channel:string; template_key:string; status:string; provider_message_id:string|null};
export function planBookingCommunicationRecovery(input:{
 status:string; amountPaid:number; paidAt:string|null; smsConsent:boolean;
 phone:string|null; customerConsent:SmsConsentStatus; ledgerConsent:SmsConsentStatus;
 events:Event[];
}) {
 const keys:Record<BookingCommunicationKind,[string,string]>={
  customer_email:["email","booking_confirmation"],
  business_email:["email","manager_new_booking"],
  receipt:["email","payment_receipt"],
  sms:["sms","booking_confirmation"],
 };
 const eligible=input.status==="confirmed" && input.amountPaid>0 && Boolean(input.paidAt);
 const consent=resolveCurrentSmsConsent({phone:input.phone,customerStatus:input.customerConsent,ledgerStatus:input.ledgerConsent});
 return bookingCommunicationKinds.map(kind=>{
  const [channel,template]=keys[kind];
  const exists=input.events.some(e=>e.channel===channel && e.template_key===template);
  const reason=!eligible?"booking_not_paid_and_confirmed":exists?"existing_event_review_required":
   kind==="sms"&&(!input.smsConsent||!consent.canSendSms)?"sms_consent_unavailable":"missing";
  return {kind,reason,eligible:reason==="missing"};
 });
}
