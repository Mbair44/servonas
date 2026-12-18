import type {SupabaseClient} from "@supabase/supabase-js";
import {sendExpoPush} from "./expoPush";

type PaymentNotice={businessId:string;bookingId:string;reference:string;amountCents:number;currency:string};
type Metadata={bookingId:string;jobId:string|null;amountCents:number;currency:string;pushState:string;leaseUntil?:string;attempts?:number;devices?:Record<string,string>;tickets?:Record<string,string>;submittedAt?:string;receipts?:Record<string,string>};

/** Store the payment notice before attempting delivery so the worker can retry it. */
export async function notifyBookingPayment(db:SupabaseClient,input:PaymentNotice){
 if(!input.reference||input.amountCents<=0)return;
 const {data:booking,error:bookingError}=await db.from("bookings").select("booking_number,job_id")
  .eq("business_id",input.businessId).eq("id",input.bookingId).single();
 if(bookingError||!booking)throw new Error("Paid booking could not be loaded.");
 const {data:business,error:businessError}=await db.from("businesses").select("slug").eq("id",input.businessId).single();
 if(businessError||!business)throw new Error("Paid booking workspace could not be loaded.");
 const {data:preferences,error:preferenceError}=await db.from("business_notification_preferences")
  .select("payments_enabled").eq("business_id",input.businessId).maybeSingle();
 if(preferenceError)throw new Error("Payment notification preferences could not be read.");
 if(preferences?.payments_enabled===false)return;
 const amount=new Intl.NumberFormat("en-US",{style:"currency",currency:input.currency.toUpperCase()}).format(input.amountCents/100);
 const {data:notice,error}=await db.from("business_notifications").upsert({
  business_id:input.businessId,type:"booking_payment_received",category:"payments",
  title:"Booking payment received",body:`${amount} received for booking #${booking.booking_number}`,
  priority:"normal",action_label:booking.job_id?"View job":null,
  action_url:booking.job_id?`/app/${encodeURIComponent(business.slug)}/jobs/${encodeURIComponent(booking.job_id)}`:null,external_resource_id:input.bookingId,
  dedupe_key:`booking-payment:${input.reference}`,
  metadata:{bookingId:input.bookingId,jobId:booking.job_id,amountCents:input.amountCents,currency:input.currency,pushState:"pending"}
 },{onConflict:"business_id,dedupe_key",ignoreDuplicates:true}).select("id").maybeSingle();
 if(error)throw new Error("Payment notification could not be saved.");
 if(notice)await deliverBookingPaymentPush(db,notice.id);
}

export async function deliverBookingPaymentPush(db:SupabaseClient,id:string){
 const {data:row,error}=await db.from("business_notifications").select("id,business_id,title,body,metadata,updated_at")
  .eq("id",id).eq("type","booking_payment_received").maybeSingle();
 if(error)throw new Error("Payment notification could not be loaded.");
 if(!row)return;
 const meta=row.metadata as Metadata;
 if(meta.pushState!=="pending"&&!(meta.pushState==="processing"&&Date.parse(meta.leaseUntil??"")<Date.now()))return;
 const claimed={...meta,pushState:"processing",leaseUntil:new Date(Date.now()+5*60_000).toISOString()};
 const now=new Date().toISOString();
 const claim=await db.from("business_notifications").update({metadata:claimed,updated_at:now})
  .eq("id",id).eq("updated_at",row.updated_at).select("id").maybeSingle();
 if(claim.error||!claim.data)return;
 const devices={...meta.devices},tickets={...meta.tickets};
 try{
  const [{data:members,error:memberError},{data:registrations,error:deviceError}]=await Promise.all([
   db.from("business_members").select("user_id").eq("business_id",row.business_id).in("role",["owner","admin","manager"]),
   db.from("mobile_device_registrations").select("id,user_id,expo_push_token").eq("business_id",row.business_id).eq("is_active",true).not("installation_id","is",null),
  ]);
  if(memberError||deviceError)throw new Error("Device lookup failed.");
  const allowed=new Set((members??[]).map(member=>member.user_id));
  const eligible=(registrations??[]).filter(device=>allowed.has(device.user_id));
  for(const device of eligible){
   if(devices[device.id])continue;
   const result=await sendExpoPush({token:device.expo_push_token,title:row.title,body:row.body,
    data:{type:"booking_payment_received",businessId:row.business_id,bookingId:meta.bookingId,jobId:meta.jobId}});
   if(result.kind==="temporary")continue;
   devices[device.id]=result.kind;
   if(result.kind==="accepted"&&result.ticketId)tickets[device.id]=result.ticketId;
   const saved=await db.from("business_notifications").update({metadata:{...claimed,devices,tickets,submittedAt:meta.submittedAt??new Date().toISOString()}})
    .eq("id",id).eq("updated_at",now);
   if(saved.error)throw new Error("Push outcome could not be saved.");
   if(result.kind==="invalid_token")await db.from("mobile_device_registrations")
    .update({is_active:false,deactivated_at:new Date().toISOString()}).eq("id",device.id).eq("business_id",row.business_id);
  }
  const retry=eligible.some(device=>!devices[device.id]);
  const attempts=(meta.attempts??0)+1;
  const state=retry&&attempts<5?"pending":retry?"failed":Object.keys(tickets).length?"awaiting_receipts":eligible.length?"complete":"no_devices";
  await db.from("business_notifications").update({metadata:{...meta,devices,tickets,submittedAt:meta.submittedAt??new Date().toISOString(),attempts,pushState:state,leaseUntil:null},updated_at:new Date().toISOString()})
   .eq("id",id).eq("updated_at",now);
 }catch(error){
  console.error("Booking payment push failed",{notificationId:id,error});
  await db.from("business_notifications").update({metadata:{...meta,devices,tickets,submittedAt:meta.submittedAt??new Date().toISOString(),pushState:"pending",leaseUntil:null},updated_at:new Date().toISOString()})
   .eq("id",id).eq("updated_at",now);
 }
}

export async function dispatchBookingPaymentPushes(db:SupabaseClient){
 const {data,error}=await db.from("business_notifications").select("id,metadata").eq("type","booking_payment_received")
  .in("metadata->>pushState",["pending","processing"]).order("created_at").limit(100);
 if(error)throw new Error("Payment push queue could not be read.");
 for(const row of data??[])await deliverBookingPaymentPush(db,row.id);
 await reconcileBookingPaymentReceipts(db);
 return {checked:(data??[]).length};
}

async function reconcileBookingPaymentReceipts(db:SupabaseClient){
 const {data,error}=await db.from("business_notifications").select("id,business_id,metadata,updated_at")
  .eq("type","booking_payment_received").eq("metadata->>pushState","awaiting_receipts").order("created_at").limit(100);
 if(error)throw new Error("Payment push receipts could not be loaded.");
 for(const row of data??[]){
  const meta=row.metadata as Metadata;
  const age=Date.now()-Date.parse(meta.submittedAt??"");
  if(!Number.isFinite(age)||age<15*60_000)continue;
  const tickets=Object.entries(meta.tickets??{});if(!tickets.length)continue;
  let response:Response;
  try{response=await fetch("https://exp.host/--/api/v2/push/getReceipts",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ids:tickets.map(([,id])=>id)})});}
  catch{continue;}
  if(!response.ok)continue;
  const result=await response.json().catch(()=>null) as {data?:Record<string,{status:string;details?:{error?:string}}>}|null;
  if(!result?.data)continue;
  const receipts={...meta.receipts};
  for(const [deviceId,ticketId] of tickets){
   const receipt=result.data[ticketId];
   if(!receipt){if(age>=24*3600_000)receipts[deviceId]="receipt_unavailable";continue;}
   receipts[deviceId]=receipt.status==="ok"?"provider_accepted":receipt.details?.error??"provider_error";
   if(receipt.details?.error==="DeviceNotRegistered")await db.from("mobile_device_registrations")
    .update({is_active:false,deactivated_at:new Date().toISOString()}).eq("business_id",row.business_id).eq("id",deviceId);
  }
  const complete=tickets.every(([deviceId])=>Boolean(receipts[deviceId]));
  await db.from("business_notifications").update({metadata:{...meta,receipts,pushState:complete?"complete":"awaiting_receipts"},updated_at:new Date().toISOString()})
   .eq("id",row.id).eq("updated_at",row.updated_at);
 }
}
