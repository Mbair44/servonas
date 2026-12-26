import {sendExpoPush,type ExpoPushResult} from "../mobilePush/expoPush";
import {resolveSmsConsent} from "../communications/smsConsentResolution";

export type FailureContext={
 businessId:string;bookingId:string;jobId:string;jobNumber?:string|number|null;bookingNumber:string|number|null;
 customerId:string|null;customerFirstName:string|null;balanceCents:number;businessName:string;
 declineCode:string|null;errorCode:string|null;token:string|null;privacy:boolean;
};
type Result={status:"accepted"|"suppressed"|"uncertain"|"rejected";outcome:string;reference?:string};
export type FailureDeliveryDependencies={
 consent:(context:FailureContext)=>Promise<{allowed:boolean;reason:string}>;
 sms:(context:FailureContext,incidentId:string)=>Promise<{sid:string}>;
 push:(context:FailureContext)=>Promise<ExpoPushResult>;
};
export function failureDescription(c:Pick<FailureContext,"declineCode"|"errorCode">){
 if(c.declineCode==="insufficient_funds")return "Insufficient funds";
 if(c.declineCode==="expired_card"||c.errorCode==="expired_card")return "Expired card";
 if(["payment_method_invalid","invalid_payment_method"].includes(c.errorCode??""))return "Invalid payment method";
 if(c.declineCode&&/^[a-z0-9_]{1,60}$/.test(c.declineCode)){
  const label=c.declineCode.replaceAll("_"," ");
  return label.charAt(0).toUpperCase()+label.slice(1);
 }
 return "Payment declined";
}
export function formatFailureSms(c:FailureContext,link:string){
 const amount=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c.balanceCents/100);
 return `Hi ${c.customerFirstName}! We were unable to process your remaining balance of ${amount}. Please use the secure link below to update your payment method and complete your payment:\n\n${link}\n\nThank you for choosing ${c.businessName}!`;
}
export function formatFailurePush(c:FailureContext){
 const amount=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c.balanceCents/100);
 return {token:c.token!,title:`Payment Failed — ${c.businessName}`,
  body:c.privacy?"A payment failed. Open the booking to review.":`Booking #${c.bookingNumber??c.bookingId.slice(0,8)} · Job #${c.jobNumber??c.jobId.slice(0,8)} · ${amount} · ${failureDescription(c)}. Review booking.`,
  data:{type:"payment_failed",version:1,businessId:c.businessId,bookingId:c.bookingId}};
}
/** A provider exception may mean the message was accepted. Never automatically resend it. */
export async function deliverFailure(channel:"push"|"sms",c:FailureContext|null,incidentId:string,deps:FailureDeliveryDependencies):Promise<Result>{
 if(!c||!Number.isSafeInteger(c.balanceCents)||c.balanceCents<=0)return {status:"suppressed",outcome:"resolved_or_unauthorized"};
 if(channel==="sms"){
  if(!c.customerId||!c.customerFirstName)return {status:"suppressed",outcome:"customer_unavailable"};
  let consent:Awaited<ReturnType<FailureDeliveryDependencies["consent"]>>;
  try{consent=await deps.consent(c);}catch{return {status:"suppressed",outcome:"consent_unavailable"};}
  if(!consent.allowed)return {status:"suppressed",outcome:consent.reason};
  try{const sent=await deps.sms(c,incidentId);return {status:"accepted",outcome:"provider_accepted",reference:sent.sid};}
  catch{return {status:"uncertain",outcome:"sms_submission_unconfirmed"};}
 }
 if(!c.token)return {status:"suppressed",outcome:"device_unavailable"};
 try{
  const result=await deps.push(c);
  if(result.kind==="accepted")return {status:"accepted",outcome:"expo_accepted",reference:result.ticketId};
  if(result.kind==="uncertain"||result.kind==="temporary")return {status:"uncertain",outcome:result.reason};
  return {status:"rejected",outcome:result.reason};
 }catch{return {status:"uncertain",outcome:"push_submission_unconfirmed"};}
}
