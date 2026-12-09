import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {sendExpoIncomingMessagePush} from "@/lib/mobilePush/expoPush";
import {shouldDispatchMobileNotification} from "@/lib/mobilePush/notificationPreferences";
export const runtime="nodejs";
const batch=25,maxRetries=5;
const notificationPreferencesEnabled=process.env.MOBILE_NOTIFICATION_PREFERENCES_ENABLED==="true";
const delay=(attempt:number)=>Math.min(3600,(2**Math.min(attempt,8))*30+Math.floor(Math.random()*15));
async function finish(db:NonNullable<ReturnType<typeof getSupabaseAdmin>>,id:string,owner:string,status:string,extra:Record<string,unknown>={}){return db.from("inbound_message_push_outbox").update({status,lease_owner:null,lease_expires_at:null,updated_at:new Date().toISOString(),...extra}).eq("id",id).eq("status","processing").eq("lease_owner",owner);}
async function complete(db:NonNullable<ReturnType<typeof getSupabaseAdmin>>,id:string,owner:string,submissionToken:string,status:string,extra:Record<string,unknown>={}){const {data,error}=await db.rpc("complete_inbound_message_push_submission",{p_id:id,p_lease_owner:owner,p_submission_token:submissionToken,p_status:status,p_extra:extra});if(error||data!==true){console.error("Mobile push completion was not recorded",{id,status,code:error?.code});return false;}return true;}
export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const {error:quarantineError}=await db.rpc("quarantine_expired_inbound_message_push_submissions");
 if(quarantineError){console.error("Mobile push uncertainty reconciliation failed",{code:quarantineError.code});return NextResponse.json({error:"Push reconciliation failed"},{status:500});}
 const {error:reconcileError}=await db.rpc("reconcile_recent_inbound_message_push_intents",{p_limit:batch});
 if(reconcileError){console.error("Mobile push reconciliation failed",{code:reconcileError.code});return NextResponse.json({error:"Push reconciliation failed"},{status:500});}
 const owner=`mobile-push:${randomUUID()}`;
 const {data:claimed,error}=await db.rpc("claim_inbound_message_push_outbox",{p_limit:batch,p_lease_owner:owner});
 if(error){console.error("Mobile push claim failed",{code:error.code});return NextResponse.json({error:"Push claim failed"},{status:500});}
 let accepted=0,skipped=0,retrying=0,uncertain=0;
 for(const item of claimed??[]){
  const [{data:message},{data:device},{data:business}]=await Promise.all([
   db.from("customer_messages").select("id,business_id,direction,customer_id").eq("id",item.message_id).eq("business_id",item.business_id).maybeSingle(),
   db.from("mobile_device_registrations").select("id,user_id,expo_push_token,installation_id,is_active,updated_at").eq("id",item.device_registration_id).eq("business_id",item.business_id).maybeSingle(),
   db.from("businesses").select("name").eq("id",item.business_id).maybeSingle(),
  ]);
  if(!message||message.direction!=="inbound"||!device?.is_active||!device.installation_id||!business){await finish(db,item.id,owner,"terminal_failure",{provider_outcome:{reason:"source_or_device_unavailable"}});skipped++;continue;}
  const [{data:employee},{data:membership}]=await Promise.all([
   db.from("employees").select("id,is_active").eq("business_id",item.business_id).eq("auth_user_id",device.user_id).eq("is_active",true).maybeSingle(),
   db.from("business_members").select("role").eq("business_id",item.business_id).eq("user_id",device.user_id).in("role",["owner","admin","manager"]).maybeSingle(),
  ]);
  const {data:pref}=notificationPreferencesEnabled&&employee?await db.from("employee_mobile_notification_preferences").select("receive_incoming_text_notifications").eq("business_id",item.business_id).eq("employee_id",employee.id).maybeSingle():{data:null};
  if(!employee||!membership||(!notificationPreferencesEnabled?false:!shouldDispatchMobileNotification("incoming_customer_message",pref))){await finish(db,item.id,owner,"terminal_failure",{provider_outcome:{reason:"authorization_revoked"}});skipped++;continue;}
  const submissionToken=randomUUID();const {data:begun,error:beginError}=await db.rpc("begin_inbound_message_push_submission",{p_id:item.id,p_lease_owner:owner,p_submission_token:submissionToken});
  if(beginError||!begun){console.error("Mobile push submission ownership lost",{id:item.id,code:beginError?.code});skipped++;continue;}
  const result=await sendExpoIncomingMessagePush({token:device.expo_push_token,businessId:item.business_id,messageId:item.message_id,conversationKey:message.customer_id?`customer:${message.customer_id}`:null,title:business.name});
  if(result.kind==="accepted"){await complete(db,item.id,owner,submissionToken,"delivered",{provider_outcome:{accepted:true,ticket_id:result.ticketId,device_registration_updated_at:device.updated_at}});accepted++;continue;}
  if(result.kind==="invalid_token"){await db.from("mobile_device_registrations").update({is_active:false,deactivated_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",device.id).eq("business_id",item.business_id);await complete(db,item.id,owner,submissionToken,"terminal_failure",{provider_outcome:{reason:result.reason}});skipped++;continue;}
  if(result.kind==="rejected"){await complete(db,item.id,owner,submissionToken,"terminal_failure",{provider_outcome:{reason:result.reason,details:result.details}});skipped++;continue;}
  if(result.kind==="uncertain"){await complete(db,item.id,owner,submissionToken,"uncertain",{provider_outcome:{reason:"provider_outcome_uncertain",provider_reason:result.reason}});uncertain++;continue;}
  const attempts=Number(item.retry_count??0)+1;if(attempts>=maxRetries){await complete(db,item.id,owner,submissionToken,"terminal_failure",{retry_count:attempts,provider_outcome:{reason:"retry_exhausted",last_provider_outcome:{reason:result.reason}}});skipped++;continue;}
  await complete(db,item.id,owner,submissionToken,"retryable_failure",{retry_count:attempts,next_attempt_at:new Date(Date.now()+delay(attempts)*1000).toISOString(),provider_outcome:{reason:result.reason}});retrying++;
 }
 return NextResponse.json({ok:true,claimed:(claimed??[]).length,accepted,skipped,retrying,uncertain});
}
