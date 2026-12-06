import {randomUUID} from "node:crypto";
import {sendExpoIncomingMessagePush} from "@/lib/mobilePush/expoPush";
import {buildIncomingMessagePreview} from "@/lib/mobilePush/preview";
import {logPushEvent} from "@/lib/mobilePush/telemetry";

const batch=25,maxRetries=5;
const delay=(attempt:number)=>Math.min(3600,(2**Math.min(attempt,8))*30+Math.floor(Math.random()*15));
type Db=any;
type DispatchSummary={claimed:number;accepted:number;skipped:number;retrying:number;uncertain:number};
type PushSender=typeof sendExpoIncomingMessagePush;

async function finish(db:Db,id:string,owner:string,status:string,extra:Record<string,unknown>={}){
 return db.from("inbound_message_push_outbox").update({status,lease_owner:null,lease_expires_at:null,updated_at:new Date().toISOString(),...extra}).eq("id",id).eq("status","processing").eq("lease_owner",owner);
}
async function complete(db:Db,id:string,owner:string,token:string,status:string,extra:Record<string,unknown>={}){
 const {data,error}=await db.rpc("complete_inbound_message_push_submission",{p_id:id,p_lease_owner:owner,p_submission_token:token,p_status:status,p_extra:extra});
 if(error||data!==true){console.error("Mobile push completion was not recorded",{id,status,code:error?.code});return false;}
 return true;
}

/** Claims and submits push intents. Both the webhook fast path and the cron fallback use this. */
export async function dispatchInboundMessagePushes(db:Db,sendPush:PushSender=sendExpoIncomingMessagePush):Promise<DispatchSummary>{
 const {error:quarantineError}=await db.rpc("quarantine_expired_inbound_message_push_submissions");
 if(quarantineError)throw new Error("Push reconciliation failed");
 const {error:reconcileError}=await db.rpc("reconcile_recent_inbound_message_push_intents",{p_limit:batch});
 if(reconcileError)throw new Error("Push reconciliation failed");
 const owner=`mobile-push:${randomUUID()}`;
 const {data:claimed,error}=await db.rpc("claim_inbound_message_push_outbox",{p_limit:batch,p_lease_owner:owner});
 if(error)throw new Error("Push claim failed");
 let accepted=0,skipped=0,retrying=0,uncertain=0;
 for(const item of claimed??[]){
  logPushEvent("claimed",{traceId:item.trace_id??null,workerId:owner,deliveryId:item.id});
  const [messageResult,deviceResult,businessResult]=await Promise.all([
   db.from("customer_messages").select("id,business_id,direction,customer_id").eq("id",item.message_id).eq("business_id",item.business_id).maybeSingle(),
   db.from("mobile_device_registrations").select("id,user_id,expo_push_token,installation_id,is_active").eq("id",item.device_registration_id).eq("business_id",item.business_id).maybeSingle(),
   db.from("businesses").select("name").eq("id",item.business_id).maybeSingle(),
  ]);
  const traceId=item.trace_id??null;
  if(messageResult.error||deviceResult.error||businessResult.error){
   const errors=[messageResult.error,deviceResult.error,businessResult.error].filter(Boolean).map((error:any)=>({code:error.code??null,message:String(error.message??"database lookup failed").slice(0,160)}));
   logPushEvent("base_lookup_failed",{traceId,deliveryId:item.id,errors});
   await finish(db,item.id,owner,"retryable_failure",{retry_count:Number(item.retry_count??0)+1,next_attempt_at:new Date(Date.now()+30_000).toISOString(),provider_outcome:{reason:"temporary_database_failure",errors}});retrying++;continue;
  }
  const message=messageResult.data,device=deviceResult.data,business=businessResult.data;
  if(!message||message.direction!=="inbound"||!device?.is_active||!device.installation_id||!business){logPushEvent("source_missing",{traceId,deliveryId:item.id});await finish(db,item.id,owner,"terminal_failure",{provider_outcome:{reason:"source_or_device_unavailable"}});skipped++;continue;}
  const [{data:employee},{data:membership}]=await Promise.all([
   db.from("employees").select("id,is_active").eq("business_id",item.business_id).eq("auth_user_id",device.user_id).eq("is_active",true).maybeSingle(),
   db.from("business_members").select("role").eq("business_id",item.business_id).eq("user_id",device.user_id).in("role",["owner","admin","manager"]).maybeSingle(),
  ]);
  const {data:pref}=employee?await db.from("employee_mobile_notification_preferences").select("receive_incoming_text_notifications").eq("business_id",item.business_id).eq("employee_id",employee.id).maybeSingle():{data:null};
  if(!employee||!membership||!pref?.receive_incoming_text_notifications){await finish(db,item.id,owner,"terminal_failure",{provider_outcome:{reason:"authorization_revoked"}});skipped++;continue;}
  const submissionToken=randomUUID();const {data:begun,error:beginError}=await db.rpc("begin_inbound_message_push_submission",{p_id:item.id,p_lease_owner:owner,p_submission_token:submissionToken});
  if(beginError||!begun){logPushEvent("submission_not_owned",{traceId:item.trace_id??null,deliveryId:item.id,workerId:owner});skipped++;continue;}
  logPushEvent("submission_started",{traceId:item.trace_id??null,deliveryId:item.id,workerId:owner});
  let customer:null|{first_name?:string|null;last_name?:string|null;company_name?:string|null}=null,attachments:null|{content_type?:string|null}[]=null;
  await Promise.all([
   message.customer_id?db.from("customers").select("first_name,last_name,company_name").eq("id",message.customer_id).eq("business_id",item.business_id).maybeSingle().then((result:any)=>{if(result.error)logPushEvent("customer_enrichment_failed",{traceId,deliveryId:item.id,error:{code:result.error.code??null,message:String(result.error.message??"lookup failed").slice(0,160)}});else customer=result.data;}):Promise.resolve(),
   db.from("customer_message_attachments").select("content_type,ordinal").eq("message_id",message.id).eq("business_id",item.business_id).order("ordinal").limit(10).then((result:any)=>{if(result.error)logPushEvent("attachment_enrichment_failed",{traceId,deliveryId:item.id,error:{code:result.error.code??null,message:String(result.error.message??"lookup failed").slice(0,160)}});else attachments=result.data??[];})
  ]);
  const preview=buildIncomingMessagePreview({customer,phone:message.counterparty_phone_e164,body:message.body,attachments,businessName:business.name});
  const result=await sendPush({token:device.expo_push_token,businessId:item.business_id,messageId:item.message_id,conversationKey:message.customer_id?`customer:${message.customer_id}`:null,...preview});
  if(result.kind==="accepted"){await complete(db,item.id,owner,submissionToken,"delivered",{provider_outcome:{accepted:true}});logPushEvent("submission_accepted",{traceId:item.trace_id??null,deliveryId:item.id});accepted++;continue;}
  if(result.kind==="invalid_token"){await db.from("mobile_device_registrations").update({is_active:false,deactivated_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",device.id).eq("business_id",item.business_id);await complete(db,item.id,owner,submissionToken,"terminal_failure",{provider_outcome:{reason:result.reason}});skipped++;continue;}
  if(result.kind==="rejected"){await complete(db,item.id,owner,submissionToken,"terminal_failure",{provider_outcome:{reason:result.reason,details:result.details}});skipped++;continue;}
  if(result.kind==="uncertain"){await complete(db,item.id,owner,submissionToken,"uncertain",{provider_outcome:{reason:"provider_outcome_uncertain",provider_reason:result.reason}});logPushEvent("submission_uncertain",{traceId:item.trace_id??null,deliveryId:item.id,reason:result.reason});uncertain++;continue;}
  const attempts=Number(item.retry_count??0)+1;
  if(attempts>=maxRetries){await complete(db,item.id,owner,submissionToken,"terminal_failure",{retry_count:attempts,provider_outcome:{reason:"retry_exhausted",last_provider_outcome:{reason:result.reason}}});skipped++;continue;}
  await complete(db,item.id,owner,submissionToken,"retryable_failure",{retry_count:attempts,next_attempt_at:new Date(Date.now()+delay(attempts)*1000).toISOString(),provider_outcome:{reason:result.reason}});retrying++;
 }
 return {claimed:(claimed??[]).length,accepted,skipped,retrying,uncertain};
}
