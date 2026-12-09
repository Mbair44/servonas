import {after,NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {getTwilioCredentials} from "@/lib/communications/twilioCredentials";
import {advanceMissedCallConversation} from "@/lib/missedCallRecovery";
import {twilioWebhookUrl,validTwilioSignature} from "@/lib/twilioWebhook";
import {resolveConfiguredInboundWebhookSecurity} from "@/lib/twilio/inboundWebhookSecurity";
import {recordTenantMessageUsage} from "@/lib/twilio/messageUsage";
import {sendInboundSmsEmailAlert} from "@/lib/communications/inboundSmsEmailService";
import {maxCustomerMediaAttachments,processCustomerMessageMedia,supportedCustomerMedia} from "@/lib/customerMessages/media";
import {isBusinessTwilioEnabled} from "@/lib/twilio/access";
import {dispatchInboundMessagePushes} from "@/lib/mobilePush/dispatcher";
import {pushTraceId,logPushEvent} from "@/lib/mobilePush/telemetry";

export const runtime="nodejs";

type IntakeResult={duplicate:boolean;message_id:string;business_id:string;customer_id:string;reply:boolean;reply_body?:string;to?:string;from?:string};

export async function POST(request:Request){
 const raw=await request.text(),params=new URLSearchParams(raw),signature=request.headers.get("x-twilio-signature")??"";
 const accountSid=params.get("AccountSid")??"",to=params.get("To")??"";
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const security=await resolveConfiguredInboundWebhookSecurity(accountSid,to);
 if(!security)return NextResponse.json({error:"Webhook account is not securely configured"},{status:403});
 if(security.mode==="tenant"&&security.businessId&&!(await isBusinessTwilioEnabled(security.businessId)))return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>',{headers:{"Content-Type":"text/xml"}});
 const token=security.token;
 const webhookUrl=twilioWebhookUrl(request,"TWILIO_INBOUND_WEBHOOK_URL");
 if(!token||!validTwilioSignature(webhookUrl,params,signature,token))return NextResponse.json({error:"Invalid signature"},{status:403});
 const sid=params.get("MessageSid")??params.get("SmsMessageSid")??"",from=params.get("From")??"",body=params.get("Body")??"",numMedia=Math.min(Math.max(Number(params.get("NumMedia")||0),0),maxCustomerMediaAttachments);
 // Existing intake classification requires text. A private marker keeps its legacy
 // record valid; the customer timeline itself retains the real (possibly blank) body.
 const intakeBody=body||numMedia?body||"[MMS attachment]":body;
 const {data,error}=await db.rpc("process_inbound_sms",{p_provider_message_id:sid,p_from_phone:from,p_to_phone:to,p_body:intakeBody,...(security.mode==="tenant"?{p_business_id:security.businessId,p_account_sid:accountSid,p_opt_out_type:params.get("OptOutType")??""}:{})});
 if(error){
  console.error("Inbound SMS processing failed",{code:error.code,businessId:security.mode==="tenant"?security.businessId:null});
  return NextResponse.json({error:error.code==="P0002"?"Number not configured":"Processing failed"},{status:error.code==="P0002"?404:500});
 }
 const result=data as IntakeResult;
 if(security.mode==="tenant"&&result.business_id!==security.businessId)return NextResponse.json({error:"Tenant mismatch"},{status:403});
 let timelineMessageId:string|null=null;
 if(!result.duplicate){
  const receivedAt=new Date().toISOString();
  const {data:timeline,error:timelineError}=await db.from("customer_messages").upsert({business_id:result.business_id,customer_id:result.customer_id,counterparty_phone_e164:from,direction:"inbound",provider:"twilio",provider_message_id:sid,body,status:"received",source_type:"inbound_sms",received_at:receivedAt,created_at:receivedAt,updated_at:receivedAt},{onConflict:"provider,provider_message_id"}).select("id").single();
  if(timelineError) console.error("Inbound SMS timeline persistence failed",{businessId:result.business_id,messageSid:sid,code:timelineError.code});
  else if(timeline){
   timelineMessageId=timeline.id;
   if(numMedia){
   const attachments=Array.from({length:numMedia},(_,ordinal)=>{const contentType=(params.get(`MediaContentType${ordinal}`)??"application/octet-stream").split(";")[0].toLowerCase();return{business_id:result.business_id,message_id:timeline.id,ordinal,direction:"inbound",content_type:supportedCustomerMedia.has(contentType)?contentType:"application/octet-stream",provider_media_url:params.get(`MediaUrl${ordinal}`),processing_status:"queued"};}).filter(row=>Boolean(row.provider_media_url));
   if(attachments.length){const {error:mediaError}=await db.from("customer_message_attachments").upsert(attachments,{onConflict:"message_id,ordinal",ignoreDuplicates:true});if(mediaError)console.error("Inbound MMS queue persistence failed",{businessId:result.business_id,messageSid:sid,code:mediaError.code});}
   // `after` is a tracked Next/Vercel post-response task, not an unobserved
   // promise. The durable queue remains the source of truth if it is delayed.
   if(attachments.length)after(async()=>{try{await processCustomerMessageMedia(Math.min(attachments.length,10));}catch(error){console.error("Inbound MMS fast worker failed",{messageSid:sid,name:error instanceof Error?error.name:"unknown"});}});
   }
  }
 }
 // The timeline insert and this idempotent outbox enqueue are replayable as a
 // pair. If either postgrest call failed before acknowledgement, Twilio retry
 // resolves the same message row and fills any missing per-device intents.
 if(!timelineMessageId){const {data:existing,error:existingError}=await db.from("customer_messages").select("id").eq("business_id",result.business_id).eq("provider","twilio").eq("provider_message_id",sid).maybeSingle();if(existingError||!existing)return NextResponse.json({error:"Timeline persistence failed"},{status:503});timelineMessageId=existing.id;}
 const {error:pushIntentError}=await db.rpc("enqueue_inbound_message_push_intents",{p_business_id:result.business_id,p_message_id:timelineMessageId});
 if(pushIntentError){console.error("Inbound push intent enqueue failed",{businessId:result.business_id,messageId:timelineMessageId,code:pushIntentError.code});return NextResponse.json({error:"Notification persistence failed"},{status:503});}
 // The durable intent is acknowledged before dispatch begins. `after` lets the
 // platform run the fast path after the Twilio response while the five-minute
 // cron remains the recovery path if this task is delayed or interrupted.
 const traceId=pushTraceId(timelineMessageId!);
 logPushEvent("fast_path_registered",{traceId,dispatchMode:"after"});
 after(async()=>{const startedAt=Date.now();logPushEvent("fast_path_started",{traceId,dispatchMode:"after"});try{const result=await dispatchInboundMessagePushes(db);logPushEvent("fast_path_completed",{traceId,dispatchMode:"after",durationMs:Date.now()-startedAt,...result});}catch(error){logPushEvent("fast_path_failed",{traceId,dispatchMode:"after",durationMs:Date.now()-startedAt,errorName:error instanceof Error?error.name:"unknown"});}});
 if(!result.duplicate)console.info("Twilio inbound SMS received",{businessId:result.business_id,messageId:result.message_id,duplicate:false});
 if(!result.duplicate){
  const {data:alertSettings,error:alertSettingsError}=await db.from("business_inbound_sms_settings").select("email_alerts_enabled").eq("business_id",result.business_id).maybeSingle();
  const {data:business,error:businessError}=alertSettings?.email_alerts_enabled?await db.from("businesses").select("name,email,slug").eq("id",result.business_id).maybeSingle():{data:null,error:null};
  const {data:customer,error:customerError}=business?.email?await db.from("customers").select("first_name,last_name,company_name").eq("business_id",result.business_id).eq("id",result.customer_id).maybeSingle():{data:null,error:null};
  if(alertSettingsError||businessError||customerError)console.error("Inbound SMS email alert lookup failed",{businessId:result.business_id,messageId:result.message_id,settingsCode:alertSettingsError?.code,businessCode:businessError?.code,customerCode:customerError?.code});
  else if(alertSettings?.email_alerts_enabled&&business?.email){
   const baseUrl=(process.env.NEXT_PUBLIC_APP_URL??process.env.NEXT_PUBLIC_SITE_URL??"https://servonas.com").replace(/\/$/,"");
   const customerName=customer?.company_name||[customer?.first_name,customer?.last_name].filter(Boolean).join(" ")||from;
   await sendInboundSmsEmailAlert({businessId:result.business_id,businessName:business.name,recipient:business.email,messageId:result.message_id,customerId:result.customer_id,customerName,fromPhone:from,body,inboxUrl:`${baseUrl}/app/${encodeURIComponent(business.slug)}/messages?customerId=${encodeURIComponent(result.customer_id)}&phone=${encodeURIComponent(from)}`});
  }
 }
 if(security.mode==="tenant"&&security.businessId){try{await recordTenantMessageUsage({businessId:security.businessId,accountSid,messageSid:sid,direction:"inbound",status:params.get("SmsStatus")??"received",from,to,numSegments:Number(params.get("NumSegments")||1),numMedia,messagingServiceSid:params.get("MessagingServiceSid"),occurredAt:new Date().toISOString(),sourceType:"inbound_sms",sourceId:result.message_id});}catch(error){console.error("Tenant inbound usage capture failed",{businessId:security.businessId,errorName:error instanceof Error?error.name:"unknown"});return NextResponse.json({error:"Usage persistence failed"},{status:503});}}
 // Tenant replies are recorded without legacy parent-account auto sends.
 if(security.mode==="tenant"||result.duplicate)return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>',{headers:{"Content-Type":"text/xml"}});
 const recovery=await advanceMissedCallConversation(db,{businessId:result.business_id,customerId:result.customer_id,providerMessageId:sid,body});
 if(recovery)return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response/>",{headers:{"Content-Type":"text/xml"}});
 if(result.duplicate||!result.reply)return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response/>",{headers:{"Content-Type":"text/xml"}});
 const twilio=getTwilioCredentials();
 if(!twilio.configured){
  await db.from("inbound_sms_messages").update({auto_reply_status:"failed",auto_reply_error:"Twilio outbound delivery is not configured."}).eq("id",result.message_id);
  return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response/>",{headers:{"Content-Type":"text/xml"}});
 }
 try{
  const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilio.accountSid}/Messages.json`,{method:"POST",headers:{Authorization:`Basic ${Buffer.from(`${twilio.username}:${twilio.password}`).toString("base64")}`,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({To:result.to!,From:result.from!,Body:result.reply_body!})});
  const provider=await response.json() as {sid?:string;message?:string};
  if(!response.ok||!provider.sid)throw new Error(provider.message||`Twilio HTTP ${response.status}`);
  await db.from("inbound_sms_messages").update({auto_reply_status:"sent",auto_reply_provider_message_id:provider.sid,auto_reply_error:null}).eq("id",result.message_id);
 }catch(error){
  const message=error instanceof Error?error.message:"Auto reply failed";
  await db.from("inbound_sms_messages").update({auto_reply_status:"failed",auto_reply_error:message.slice(0,1000)}).eq("id",result.message_id);
  console.error("Inbound SMS auto reply failed",{messageId:result.message_id,message});
 }
 return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response/>",{headers:{"Content-Type":"text/xml"}});
}
