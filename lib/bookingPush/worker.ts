import {randomUUID} from "node:crypto";
import {sendExpoPush} from "@/lib/mobilePush/expoPush";
import {fetchExpoReceipts} from "@/lib/mobilePush/expoReceipts";
import {formatBookingPush,type BookingPushContext} from "./format";
type Db=any;
export async function dispatchBookingPushes(db:Db,request:typeof fetch=fetch){
 const owner=`booking-push:${randomUUID()}`;
 const rpc=async(name:string,args:Record<string,unknown>)=>{const {data,error}=await db.rpc(name,args);if(error)throw Error(`Booking push ${name} failed`);return data;};
 const expanded=await rpc("expand_booking_push",{p_limit:25});
 const rows=await rpc("claim_booking_push",{p_limit:10,p_owner:owner,p_receipts:false})??[];
 let submitted=0;
 const submit=async(row:any)=>{
  const token=randomUUID();
  const context=await rpc("begin_booking_push",{p_id:row.id,p_owner:owner,p_token:token}) as (BookingPushContext&{token:string;registrationId:string;registrationUpdatedAt:string})|null;
  if(!context)return;
  const {data:device,error:deviceError}=await db.from("mobile_device_registrations")
   .select("user_id").eq("id",context.registrationId).eq("business_id",context.businessId)
   .eq("is_active",true).eq("updated_at",context.registrationUpdatedAt).maybeSingle();
  if(deviceError||!device?.user_id){
   await rpc("finish_booking_push",{p_id:row.id,p_owner:owner,p_token:token,p_status:"terminal",p_outcome:"device_changed",p_ticket:null,p_next:null});
   return;
  }
  const content=formatBookingPush(context);
  const result=await sendExpoPush({token:context.token,...content,data:{...content.data,recipientUserId:device.user_id}},request,8000);
  let status="terminal",outcome="rejected",ticket:string|null=null,next:string|null=null;
  if(result.kind==="accepted"){status="accepted";ticket=result.ticketId;outcome="accepted";submitted++;}
  else if(result.kind==="temporary"){status="retryable";outcome=result.reason;next=new Date(Date.now()+Math.min(3600,30*2**Math.min(row.attempts+1,7))*1000).toISOString();}
  else if(result.kind==="uncertain"){status="uncertain";outcome=result.reason;}
  else {outcome=result.reason;if(result.kind==="invalid_token"&&result.reason==="DeviceNotRegistered"){
   await db.from("mobile_device_registrations").update({is_active:false,deactivated_at:new Date().toISOString(),updated_at:new Date().toISOString()})
    .eq("id",context.registrationId).eq("business_id",context.businessId).eq("updated_at",context.registrationUpdatedAt);
  }}
  await rpc("finish_booking_push",{p_id:row.id,p_owner:owner,p_token:token,p_status:status,p_outcome:outcome,p_ticket:ticket,p_next:next});
 };
 for(let i=0;i<rows.length;i+=5)await Promise.all(rows.slice(i,i+5).map(submit));
 return {expanded,claimed:rows.length,submitted};
}
export async function reconcileBookingPushReceipts(db:Db,request:typeof fetch=fetch){
 const owner=`booking-receipts:${randomUUID()}`;
 const {data:rows,error}=await db.rpc("claim_booking_push",{p_limit:25,p_owner:owner,p_receipts:true});
 if(error)throw Error("Booking receipt claim failed");
 const results=await fetchExpoReceipts((rows??[]).map((r:any)=>r.ticket_id),request,8000);
 let processed=0;
 for(const row of rows??[]){
  const result=results.get(row.ticket_id)??{kind:"uncertain",reason:"missing_receipt"};
  const status=result.kind==="confirmed"?"confirmed":result.kind==="permanent_failure"?"terminal":"accepted";
  const reason="reason" in result?result.reason:"confirmed";
  const next=status==="accepted"?new Date(Date.now()+Math.min(3600,60*2**Math.min(row.receipt_attempts,6))*1000).toISOString():null;
  const {error:finishError}=await db.rpc("finish_booking_receipt",{p_id:row.id,p_owner:owner,p_status:status,p_reason:reason,p_next:next});
  if(!finishError)processed++;
 }
 return {claimed:(rows??[]).length,processed};
}
