import {SmsPreflightError} from "../twilio/smsSubmission.ts";
import type {SupabaseClient} from "@supabase/supabase-js";
import {conversations,normalizePhone,type CustomerMessage,type Contact,type CustomerMessageAttachment} from "./model.ts";
const columns="id,business_id,customer_id,counterparty_phone_e164,direction,body,status,source_type,read_at,created_at,sent_at,received_at,provider_message_id";
export async function loadInbox(db:SupabaseClient,businessId:string){
 const messages:CustomerMessage[]=[];
 for(let offset=0;;offset+=500){const {data,error}=await db.from("customer_messages").select(columns).eq("business_id",businessId).order("created_at").order("id").range(offset,offset+499);if(error)throw new Error("Could not load messages.");messages.push(...data as CustomerMessage[]);if(data.length<500)break;}
 const messageIds=messages.map(message=>message.id),attachments:({message_id:string}&CustomerMessageAttachment)[]=[];
 try{for(let offset=0;offset<messageIds.length;offset+=100){const {data,error}=await db.from("customer_message_attachments").select("id,message_id,ordinal,direction,content_type,file_size_bytes,processing_status,failure_reason").eq("business_id",businessId).in("message_id",messageIds.slice(offset,offset+100)).order("ordinal");if(error)throw new Error("Could not load message attachments.");attachments.push(...(data??[]) as ({message_id:string}&CustomerMessageAttachment)[]);}}catch(error){if(error instanceof Error&&/Could not load message attachments/.test(error.message))throw error;/* Legacy test/database schemas retain SMS-only inbox reads. */}
 const byMessage=new Map<string,CustomerMessageAttachment[]>();for(const attachment of attachments)byMessage.set(attachment.message_id,[...(byMessage.get(attachment.message_id)??[]),attachment]);for(const message of messages)message.attachments=byMessage.get(message.id)??[];
 const customers:Contact[]=[];
 const ids=[...new Set(messages.flatMap(m=>m.customer_id?[m.customer_id]:[]))];
 for(let offset=0;offset<ids.length;offset+=100){const {data,error}=await db.from("customers").select("id,first_name,last_name,company_name").eq("business_id",businessId).in("id",ids.slice(offset,offset+100));if(error)throw new Error("Could not load customer names.");customers.push(...data);}
 return conversations(messages,customers);
}
export async function markConversationRead(db:SupabaseClient,businessId:string,key:string){
 const thread=(await loadInbox(db,businessId)).find(c=>c.key===key);if(!thread)throw new Error("Conversation not found in this workspace.");
 const ids=thread.messages.filter(m=>m.direction==="inbound"&&!m.read_at).map(m=>m.id),now=new Date().toISOString();
 for(let offset=0;offset<ids.length;offset+=100){const {error}=await db.from("customer_messages").update({read_at:now,updated_at:now}).eq("business_id",businessId).eq("direction","inbound").is("read_at",null).in("id",ids.slice(offset,offset+100));if(error)throw new Error("Could not mark messages read.");}
 return ids;
}
type Send=(input:{businessId:string;to:string;body:string;sourceType:string;sourceId:string;customerId?:string;attachmentIds?:string[];attachmentOwnerId?:string})=>Promise<{sid:string;persistenceWarning?:string}>;
type ReplyTarget={customerId:string;phone:string};
const validPhone=(phone:string)=>/^\+[1-9]\d{7,14}$/.test(normalizePhone(phone));
async function conversationTarget(db:SupabaseClient,businessId:string,input:{key:string;target?:ReplyTarget}){
 const existing=(await loadInbox(db,businessId)).find(c=>c.key===input.key);
 if(existing)return{phone:existing.phone,customerId:existing.key.startsWith("customer:")?existing.key.slice("customer:".length):null};
 const target=input.target;
 if(!target||input.key!==`customer:${target.customerId}`||!validPhone(target.phone))throw new Error("Conversation not found in this workspace.");
 const phone=normalizePhone(target.phone),{data:customer,error}=await db.from("customers").select("id,phone,secondary_phone,phone_normalized").eq("business_id",businessId).eq("id",target.customerId).eq("is_deleted",false).single();
 if(error||!customer)throw new Error("Customer not found in this workspace.");
 const phones=[customer.phone,customer.secondary_phone,customer.phone_normalized].filter((value):value is string=>Boolean(value)).map(normalizePhone);
 if(!phones.includes(phone))throw new Error("That phone number does not belong to this customer.");
 return{phone,customerId:customer.id};
}
export async function replyToConversation(db:SupabaseClient,businessId:string,input:{key:string;body:string;requestId:string;attachmentIds?:string[];target?:ReplyTarget;attachmentOwnerId?:string},send:Send){
 const body=input.body.trim(),attachmentIds=[...new Set(input.attachmentIds??[])];if((!body&&!attachmentIds.length)||body.length>1600||attachmentIds.length>10)throw new Error("Enter a message or up to 10 attachments.");
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.requestId))throw new Error("Invalid send request.");
 const thread=await conversationTarget(db,businessId,input),to=normalizePhone(thread.phone);if(!/^\+[1-9]\d{7,14}$/.test(to))throw new Error("This conversation does not have a valid reply number.");
 const {error:claimError}=await db.from("customer_message_send_requests").insert({business_id:businessId,request_id:input.requestId,conversation_key:input.key,body,attachment_ids:attachmentIds});
 let sid:string;let persistenceWarning:string|undefined;
 if(claimError){
  if(claimError.code!=="23505")throw new Error("Could not reserve this send. Please try again.");
  const {data:existing,error}=await db.from("customer_message_send_requests").select("conversation_key,body,attachment_ids,provider_message_id").eq("business_id",businessId).eq("request_id",input.requestId).single();
  if(error||existing?.conversation_key!==input.key||existing.body!==body||JSON.stringify(existing.attachment_ids??[])!==JSON.stringify(attachmentIds))throw new Error("This send request was already used.");
  if(!existing.provider_message_id)throw new Error("This send is pending or its delivery is uncertain. Refresh before sending another message; this request will not be sent twice.");
  sid=existing.provider_message_id;
 }else{
  let result:Awaited<ReturnType<Send>>;
  try{result=await send({businessId,to,body,sourceType:"manual_reply",sourceId:input.requestId,customerId:thread.customerId??undefined,attachmentIds,attachmentOwnerId:input.attachmentOwnerId});}
  catch(error){
   // Only a proven local preflight denial can release the claim. Unknown
   // outcomes and provider attempts retain it to prevent duplicate sends.
   if(error instanceof SmsPreflightError){
    const {error:releaseError}=await db.from("customer_message_send_requests").delete().eq("business_id",businessId).eq("request_id",input.requestId).is("provider_message_id",null);
    if(releaseError)throw new Error("This request could not be released. Refresh before sending again.");
   }
   throw error;
  }
  sid=result.sid;persistenceWarning=result.persistenceWarning;
  const {error}=await db.from("customer_message_send_requests").update({provider_message_id:sid}).eq("business_id",businessId).eq("request_id",input.requestId);
  if(error)throw new Error("Message accepted, but confirmation could not be saved. Refresh the inbox; do not resend.");
 }
 const {data:message,error}=await db.from("customer_messages").select(columns).eq("business_id",businessId).eq("provider","twilio").eq("provider_message_id",sid).single();
 if(error||!message)throw new Error(persistenceWarning??"Twilio accepted the message, but its history could not be loaded. Refresh the inbox; do not resend.");
 const typed=message as CustomerMessage;try{const {data:attachments}=await db.from("customer_message_attachments").select("id,ordinal,direction,content_type,file_size_bytes,processing_status,failure_reason").eq("business_id",businessId).eq("message_id",typed.id).order("ordinal");typed.attachments=(attachments??[]) as CustomerMessageAttachment[];}catch{typed.attachments=[];}
 return Object.assign(typed,persistenceWarning?{persistenceWarning}:{});
}
