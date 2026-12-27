import {getSupabaseAdmin} from "../supabaseAdmin";
import {issueStaffManageLink} from "./staffLink";
import {deliverBookingPaymentLink} from "./paymentAuthorizationNotification";
import {authorizationEnabled,AUTH_TERMS_VERSION} from "./paymentAuthorizationPolicy";

/** Fresh evidence is checked again immediately before the existing delivery
 * service submits. No scheduler or activation endpoint calls this worker. */
export function canDeliverAuthorizationReminder(input:{
 event:any;settings:any;authorization:any;booking:any;projection:unknown;now:number;
}){
 const {event:e,settings:s,authorization:a,booking:b,projection,now}=input;
 const time=(value:unknown)=>typeof value==="string"?Date.parse(value):NaN;
 const money=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
 return Boolean(e&&s&&a&&b&&e.state==="claimed"&&s.enabled===true&&s.approved_at&&s.approved_by&&
  Array.isArray(s.rules)&&s.rules.includes(e.rule)&&e.business_id===s.business_id&&
  e.business_id===a.business_id&&e.business_id===b.business_id&&e.booking_id===b.id&&
  e.authorization_id===a.id&&a.booking_id===b.id&&a.customer_id===b.customer_id&&
  a.status==="requested"&&time(a.expires_at)>now&&time(a.booking_revision)===time(b.updated_at)&&
  ["confirmed","paid","completed"].includes(b.status)&&b.payment_reconciliation_status==="clear"&&
  (e.rule!=="after_rental"||(b.status==="completed"&&time(b.rental_ends_at)<=now))&&
  !b.final_payment_authorized_at&&a.terms_version===AUTH_TERMS_VERSION&&a.currency==="USD"&&
  [b.total_cents,b.amount_paid_cents,b.balance_due_cents,a.total_cents,a.paid_cents,a.amount_cents].every(money)&&
  b.balance_due_cents>0&&a.total_cents===b.total_cents&&a.paid_cents===b.amount_paid_cents&&
  a.amount_cents===b.balance_due_cents&&["unpaid","partially_paid"].includes(String(projection)));
}

type ReminderDependencies={
 db:any;site:string|undefined;enabled:(businessId:string)=>boolean;
 issueLink:typeof issueStaffManageLink;deliver:typeof deliverBookingPaymentLink;
};
export async function processAuthorizationReminder(businessId:string,eventId:string,dependencies?:ReminderDependencies){
 const db=dependencies?dependencies.db:getSupabaseAdmin(),site=dependencies?dependencies.site:process.env.NEXT_PUBLIC_SITE_URL;
 const enabled=dependencies?.enabled??authorizationEnabled,issueLink=dependencies?.issueLink??issueStaffManageLink;
 const deliver=dependencies?.deliver??deliverBookingPaymentLink;
 if(!db||!enabled(businessId)||!site||!/^https:\/\//.test(site))return "disabled";
 const {data:event,error}=await db.from("booking_authorization_reminder_events")
  .update({state:"claimed"}).eq("business_id",businessId).eq("id",eventId).eq("state","pending")
  .select("id,business_id,booking_id,authorization_id,rule,state").maybeSingle();
 if(error||!event)return "not_claimed";
 const finish=async(state:"sent"|"suppressed"|"uncertain")=>{
  const {error}=await db.from("booking_authorization_reminder_events").update({state})
   .eq("business_id",businessId).eq("id",eventId).eq("state","claimed");
  return error?"review_required":state;
 };
 const revalidate=async()=>{
  const [settings,authorization,booking,projection,claim]=await Promise.all([
   db.from("booking_authorization_reminder_settings").select("*").eq("business_id",businessId).maybeSingle(),
   db.from("booking_payment_authorizations").select("*").eq("business_id",businessId).eq("booking_id",event.booking_id).eq("id",event.authorization_id).maybeSingle(),
   db.from("bookings").select("id,business_id,customer_id,status,updated_at,total_cents,amount_paid_cents,balance_due_cents,payment_reconciliation_status,final_payment_authorized_at,rental_ends_at,job_id")
    .eq("business_id",businessId).eq("id",event.booking_id).maybeSingle(),
   db.rpc("booking_job_payment_projection",{p_business:businessId,p_booking:event.booking_id}),
   db.from("booking_authorization_reminder_events").select("state").eq("business_id",businessId).eq("id",eventId).maybeSingle()
  ]);
  if([settings,authorization,booking,projection,claim].some(r=>r.error)||claim.data?.state!=="claimed")return false;
  return canDeliverAuthorizationReminder({event,settings:settings.data,authorization:authorization.data,
   booking:booking.data,projection:projection.data,now:Date.now()});
 };
 try{
  if(!await revalidate())return await finish("suppressed");
  if(event.rule==="after_rental"){
   const {data:business,error:businessError}=await db.from("businesses").select("slug").eq("id",businessId).maybeSingle();
   if(businessError||!business?.slug)return await finish("uncertain");
   const {error:noticeError}=await db.from("business_notifications").upsert({
    business_id:businessId,type:"booking_authorization_outstanding",category:"payments",
    title:"Payment authorization remains outstanding",
    body:"A completed rental still has an outstanding authorization request. Open the booking to review.",
    action_label:"Open jobs",action_url:`/app/${encodeURIComponent(business.slug)}/jobs`,
    dedupe_key:`booking-authorization-outstanding:${event.authorization_id}`
   },{onConflict:"business_id,dedupe_key",ignoreDuplicates:true});
   if(noticeError)return await finish("uncertain");
  }
  const token=await issueLink(db,event.booking_id,businessId);
  const url=`${site.replace(/\/$/,"")}/manage-booking/${token}?authorization=${event.authorization_id}`;
  const result=await deliver({businessId,bookingId:event.booking_id,key:eventId,url,
   automatic:true,reminderEventId:eventId,revalidate});
  return await finish(result.outcome??"uncertain");
 }catch{
  // Do not retry a potentially submitted message without reconciliation.
  return await finish("uncertain");
 }
}
