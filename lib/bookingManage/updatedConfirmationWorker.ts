import {updatedConfirmationContent,updatedConfirmationEligible} from "./updatedConfirmation";
import {acceptedPricePresentation} from "./acceptedPricePresentation";
import {issueStaffManageLink} from "./staffLink";
import {rentalEmailDeliveryIsLive} from "../emailDeliveryMode";

/** Explicitly gated email delivery. An uncertain submission is never retried automatically. */
export async function processUpdatedConfirmation(db:any,businessId:string,eventId:string,dependencies?:{
 site:string;deliver:(message:{to:string;subject:string;text:string;key:string})=>Promise<void>;
 issueLink:typeof issueStaffManageLink;
}){
 const site=dependencies?.site??process.env.NEXT_PUBLIC_SITE_URL;
 if(!dependencies&&(process.env.JIRA136_UPDATED_CONFIRMATIONS_DELIVERY_ENABLED!=="true"||
    !rentalEmailDeliveryIsLive()||!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM))return "disabled";
 let origin:string;
 try{const url=new URL(site??"");if(url.protocol!=="https:"||url.username||url.password) return "disabled";origin=url.origin;}
 catch{return "disabled";}
 const {data:event,error}=await db.from("booking_amendment_confirmation_outbox").update({state:"claimed"})
  .eq("business_id",businessId).eq("id",eventId).eq("state","pending").select("*").maybeSingle();
 if(error||!event)return "not_claimed";
 const finish=async(state:"sent"|"suppressed"|"uncertain")=>{
  const {error}=await db.from("booking_amendment_confirmation_outbox").update({state})
   .eq("business_id",businessId).eq("id",eventId).eq("state","claimed");
  return error?"review_required":state;
 };
 const evidence=async()=>{
  const [b,r]=await Promise.all([
   db.from("bookings").select("id,business_id,customer_id,status,total_cents,amount_paid_cents,balance_due_cents,tax_cents,discount_cents")
    .eq("business_id",businessId).eq("id",event.booking_id).maybeSingle(),
   db.from("booking_amendment_revision_events").select("revision_id").eq("business_id",businessId)
    .eq("booking_id",event.booking_id).eq("to_status","committed").order("created_at",{ascending:false}).limit(1).maybeSingle()
  ]);
  if(b.error||r.error||!b.data?.customer_id)return null;
  const c=await db.from("customers").select("id,business_id,is_active,preferred_contact_method,marketing_email_status,email")
   .eq("business_id",businessId).eq("id",b.data.customer_id).maybeSingle();
  if(c.error||!updatedConfirmationEligible({event,booking:b.data,customer:c.data,latestRevisionId:r.data?.revision_id??null}))return null;
  return c.data;
 };
 try{
  const customer=await evidence();if(!customer)return await finish("suppressed");
  const s=event.snapshot;
  const prices=acceptedPricePresentation(s.pricingSnapshot,{subtotal:s.subtotalCents,discount:s.discountCents,
   delivery:s.deliveryCents,tax:s.taxCents,total:s.totalCents},
   (s.items??[]).map((x:any)=>({id:x.id,name:x.name,quantity:x.quantity})));
  if(!prices)return await finish("suppressed");
  const token=await (dependencies?.issueLink??issueStaffManageLink)(db,event.booking_id,businessId,false);
  const message=updatedConfirmationContent(s,`${origin}/manage-booking/${token}`);
  message.text+="\nItem prices:\n"+prices.lines.map(x=>
   `${x.quantity} × ${x.name}: ${(x.gross/100).toFixed(2)} less ${(x.discount/100).toFixed(2)} = ${(x.net/100).toFixed(2)}`).join("\n");
  const current=await evidence();if(!current||current.email!==customer.email)return await finish("suppressed");
  const deliver=dependencies?.deliver??(async({to,subject,text,key}:{to:string;subject:string;text:string;key:string})=>{
   const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
    Authorization:`Bearer ${process.env.RESEND_API_KEY}`,"Content-Type":"application/json","Idempotency-Key":key},
    body:JSON.stringify({from:process.env.EMAIL_FROM,to:[to],subject,text})});
   if(!response.ok)throw Error("Delivery requires review.");
  });
  await deliver({to:current.email,...message,key:`booking-amendment-confirmation-${eventId}`});
  return await finish("sent");
 }catch{return await finish("uncertain");}
}

export async function processPendingUpdatedConfirmations(db:any){
 if(process.env.JIRA136_UPDATED_CONFIRMATIONS_DELIVERY_ENABLED!=="true"||!rentalEmailDeliveryIsLive())return 0;
 const {data,error}=await db.from("booking_amendment_confirmation_outbox").select("id,business_id")
  .eq("state","pending").order("created_at").limit(50);
 if(error)throw Error("Confirmation queue unavailable.");
 let processed=0;
 for(const e of data??[]){await processUpdatedConfirmation(db,e.business_id,e.id);processed++;}
 return processed;
}
