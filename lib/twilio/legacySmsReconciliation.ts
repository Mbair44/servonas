import {getSupabaseAdmin} from "../supabaseAdmin.ts";
import {getSubaccountWebhookSecretResolver} from "./subaccountWebhookSecrets.ts";
import {getSubaccountTwilioHttpClient} from "./twilioHttp.ts";
import {persistSmsHistory,validMessageSid,validReceiptId} from "./smsSendReceipts.ts";
import {recordTenantMessageUsage} from "./messageUsage.ts";

type ProviderMessage={sid:string;account_sid:string;direction:string;status:string;to:string;from:string|null;body:string;num_segments:string;num_media:string;price:string|null;price_unit:string|null;date_created:string|null;date_sent:string|null;date_updated:string|null;messaging_service_sid:string|null};

/** Recover a pre-receipt web/mobile reply using its existing usage and request records.
 * A missing or conflicting association requires manual investigation. This never sends.
 */
export async function reconcileLegacySmsReply(businessId:string,requestId:string){
 if(!validReceiptId(requestId))throw new Error("Invalid request ID.");
 const db=getSupabaseAdmin();if(!db)throw new Error("SMS storage is unavailable.");
 const {data:request,error:requestError}=await db.from("customer_message_send_requests").select("request_id,conversation_key,body,attachment_ids,provider_message_id").eq("business_id",businessId).eq("request_id",requestId).single();
 if(requestError||!request)throw new Error("SMS request not found.");
 const {data:usage,error:usageError}=await db.from("twilio_message_usage").select("twilio_account_sid,twilio_message_sid").eq("business_id",businessId).eq("source_type","manual_reply").eq("source_id",requestId).single();
 if(usageError||!usage||!validMessageSid(usage.twilio_message_sid)||request.provider_message_id&&request.provider_message_id!==usage.twilio_message_sid)throw new Error("A unique matching usage record is required.");
 const accountSid=usage.twilio_account_sid as string,sid=usage.twilio_message_sid as string;
 const token=await getSubaccountWebhookSecretResolver().getSubaccountAuthToken({businessId,subaccountSid:accountSid});if(!token)throw new Error("Tenant Twilio credential unavailable.");
 const message=await getSubaccountTwilioHttpClient(accountSid,token).request<ProviderMessage>(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages/${sid}.json`);
 if(message.sid!==sid||message.account_sid!==accountSid||!message.direction.startsWith("outbound")||message.body!==request.body)throw new Error("Twilio message does not match the request.");
 const {data:history,error:historyError}=await db.from("customer_messages").select("customer_id,counterparty_phone_e164,body").eq("business_id",businessId).eq("provider","twilio").eq("provider_message_id",sid).eq("direction","outbound").single();
 if(historyError||!history||history.counterparty_phone_e164!==message.to||history.body!==request.body)throw new Error("A matching tenant history record is required.");
 const expectedKey=history.customer_id?`customer:${history.customer_id}`:`phone:${message.to}`;
 if(request.conversation_key!==expectedKey)throw new Error("Conversation does not match the history.");
 await recordTenantMessageUsage({businessId,accountSid,messageSid:sid,direction:message.direction,status:message.status,from:message.from,to:message.to,numSegments:Number(message.num_segments),numMedia:Number(message.num_media),price:message.price,priceUnit:message.price_unit,messagingServiceSid:message.messaging_service_sid,occurredAt:message.date_sent??message.date_created??new Date().toISOString(),providerDateCreated:message.date_created,providerDateSent:message.date_sent,providerDateUpdated:message.date_updated,providerSyncedAt:new Date().toISOString(),sourceType:"manual_reply",sourceId:requestId});
 await persistSmsHistory({businessId,sid,customerId:history.customer_id,to:message.to,body:request.body,status:message.status,sourceType:"manual_reply",sentAt:message.date_sent??message.date_created??new Date().toISOString(),attachmentIds:request.attachment_ids??[]});
 const {error}=await db.from("customer_message_send_requests").update({provider_message_id:sid}).eq("business_id",businessId).eq("request_id",requestId);
 if(error)throw new Error("Could not save the request confirmation.");
 return {sid,status:message.status};
}
