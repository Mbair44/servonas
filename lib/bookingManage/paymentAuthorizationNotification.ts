import {getSupabaseAdmin} from "../supabaseAdmin";
import {sendTenantTwilioMessage} from "../twilio/messageUsage";
import {resolveCurrentSmsConsent} from "../smsConsent";
import {rentalEmailDeliveryIsLive} from "../emailDeliveryMode";
import {resolveTenantOutboundSender} from "../twilio/tenantOutboundSender";

export async function deliverBookingPaymentLink(input:{businessId:string;bookingId:string;key:string;url:string;automatic:boolean;reminderEventId?:string;revalidate?:()=>Promise<boolean>}){
 const db=getSupabaseAdmin();if(!db)throw new Error("Unavailable");
 const {data:b,error}=await db.from("bookings").select("job_id,booking_number,balance_due_cents,customer_id").eq("business_id",input.businessId).eq("id",input.bookingId).maybeSingle();
 if(error||!b?.customer_id||!b.job_id)throw new Error("Booking contact unavailable.");
 const [{data:c,error:ce},{data:business}]=await Promise.all([
  db.from("customers").select("email,phone_normalized,sms_consent_status,preferred_contact_method,marketing_email_status,is_active").eq("business_id",input.businessId).eq("id",b.customer_id).maybeSingle(),
  db.from("businesses").select("name").eq("id",input.businessId).maybeSingle()
 ]);
 if(ce||!c)throw new Error("Booking contact unavailable.");
 const {data:ledger,error:le}=c.phone_normalized?await db.from("customer_sms_consents").select("status").eq("business_id",input.businessId).eq("phone_e164",c.phone_normalized).maybeSingle():{data:null,error:null};
 const consent=resolveCurrentSmsConsent({phone:c.phone_normalized,customerStatus:c.sms_consent_status,ledgerStatus:le?null:ledger?.status});
 // Select email only before any SMS submission when the tenant sender is unavailable.
 const sender=consent.canSendSms?await resolveTenantOutboundSender(input.businessId).catch(()=>null):null;
 const smsReady=consent.canSendSms&&sender?.configured&&sender.mode==="messaging_service";
 const emailReady=c.email&&rentalEmailDeliveryIsLive()&&process.env.RESEND_API_KEY&&process.env.EMAIL_FROM;
 const channel=input.reminderEventId
  ?c.is_active!==true?null:c.preferred_contact_method==="sms"&&smsReady?"sms":
   c.preferred_contact_method==="email"&&c.marketing_email_status!=="unsubscribed"&&emailReady?"email":null
  :smsReady?"sms":emailReady?"email":null;
 const claim=input.reminderEventId?Promise.resolve({data:{id:input.reminderEventId},error:null}):input.automatic
  ?db.from("booking_payment_request_deliveries").update({channel:channel??null,...(!channel?{status:"unavailable"}:{})})
   .eq("business_id",input.businessId).eq("booking_id",input.bookingId).eq("request_key",input.key).eq("status","sending").is("channel",null).select("id").maybeSingle()
  :db.from("booking_payment_request_deliveries").insert({business_id:input.businessId,booking_id:input.bookingId,request_key:input.key,status:channel?"sending":"unavailable",channel}).select("id").single();
 const {data:delivery,error:insertError}=await claim;
 if(insertError||!delivery)return {status:"not sent; check existing delivery history before retrying"};
 if(!channel)return {status:"not sent; no authorized delivery channel is available",outcome:"suppressed" as const};
 if(input.reminderEventId&&(!input.revalidate||!await input.revalidate()))
  return {status:"not sent; authorization changed",outcome:"suppressed" as const};
 const amount=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(b.balance_due_cents)/100);
 const text=input.reminderEventId
  ?`Hi! Please review the outstanding automatic payment authorization for reservation #${b.booking_number}: ${input.url}`
  :input.automatic
  ?`Hi! ${business?.name??"Your rental business"} updated reservation #${b.booking_number}. Your remaining balance is ${amount}. Review and authorize your scheduled automatic payment securely: ${input.url}`
  :`Hi! Your remaining balance for ${business?.name??"your rental business"} booking #${b.booking_number} is ${amount}. Pay securely: ${input.url}`;
 try{
  const {data:event,error:eventError}=await db.from("job_communication_events").insert({
   job_id:b.job_id,channel,template_key:"payment_request",event_key:input.reminderEventId?`booking-authorization-reminder:${delivery.id}`:`booking-authorization:${delivery.id}`,
   ...(channel==="sms"?{recipient_phone:c.phone_normalized}:{recipient_email:c.email}),status:"queued"
  }).select("id").single();
  if(eventError||!event)throw new Error("Communication record unavailable");
  let providerId:string|null=null;
  if(channel==="sms"){
   const sent=await sendTenantTwilioMessage({businessId:input.businessId,customerId:b.customer_id,to:c.phone_normalized!,
    body:text+" Reply STOP to opt out.",sourceType:"rental_payment_request",sourceId:event.id});
   providerId=sent.sid;
  }else{
   const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,
    "Content-Type":"application/json","Idempotency-Key":input.reminderEventId?`booking-authorization-reminder-${delivery.id}`:`booking-authorization-${delivery.id}`},
    body:JSON.stringify({from:process.env.EMAIL_FROM,to:[c.email],subject:`Booking #${b.booking_number} payment`,text})});
   if(!response.ok)throw new Error("Email delivery requires review");
   providerId=(await response.json()).id??null;
  }
  await db.from("job_communication_events").update({status:"sent",provider_message_id:providerId,sent_at:new Date().toISOString()}).eq("id",event.id);
  if(!input.reminderEventId)await db.from("booking_payment_request_deliveries").update({status:"sent"}).eq("id",delivery.id);
  return {status:`sent by ${channel}`,outcome:"sent" as const};
 }catch{
  // A provider timeout is not proof of non-delivery. Do not retry or switch channels.
  if(!input.reminderEventId)await db.from("booking_payment_request_deliveries").update({status:"uncertain"}).eq("id",delivery.id);
  return {status:"delivery requires review; do not resend until reconciled",outcome:"uncertain" as const};
 }
}
