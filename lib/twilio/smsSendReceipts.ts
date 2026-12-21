import {createHash} from "node:crypto";
import {getSupabaseAdmin} from "../supabaseAdmin.ts";

export type SmsReceiptInput={businessId:string;accountSid:string;sourceType:string;sourceId:string;to:string;body:string;customerId:string|null;attachmentIds:string[];customerFacing:boolean};
export type SmsReceipt={id:string;business_id:string;account_sid:string;source_type:string;source_id:string;recipient:string;body:string;customer_id:string|null;attachment_ids:string[];customer_facing:boolean;message_sid:string|null;state:string;failure_stage?:string|null;created_at:string;payload_hash:string};
const receiptColumns="id,business_id,account_sid,source_type,source_id,recipient,body,customer_id,attachment_ids,customer_facing,message_sid,state,failure_stage,created_at,payload_hash";
export const validMessageSid=(sid:string)=>/^(SM|MM)[0-9A-Za-z]{32}$/.test(sid);
export const validReceiptId=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export function smsPayloadHash(input:SmsReceiptInput){return createHash("sha256").update(JSON.stringify([input.accountSid,input.to,input.body,input.customerId,input.attachmentIds,input.customerFacing])).digest("hex");}

export async function reserveSmsReceipt(input:SmsReceiptInput){
 const db=getSupabaseAdmin();if(!db)throw new Error("SMS storage is unavailable.");
 const hash=smsPayloadHash(input);
 const {data,error}=await db.from("tenant_sms_send_receipts").insert({business_id:input.businessId,account_sid:input.accountSid,source_type:input.sourceType,source_id:input.sourceId,payload_hash:hash,recipient:input.to,body:input.body,customer_id:input.customerId,attachment_ids:input.attachmentIds,customer_facing:input.customerFacing}).select(receiptColumns).single();
 if(!error&&data)return {receipt:data as SmsReceipt,claimed:true};
 if(error?.code!=="23505")throw new Error("Could not reserve the SMS send.");
 const {data:existing,error:readError}=await db.from("tenant_sms_send_receipts").select(receiptColumns).eq("business_id",input.businessId).eq("source_type",input.sourceType).eq("source_id",input.sourceId).single();
 if(readError||!existing||existing.payload_hash!==hash)throw new Error("This SMS request was already used with different content.");
 return {receipt:existing as SmsReceipt,claimed:false};
}

export async function getSmsReceipt(businessId:string,accountSid:string,id:string){
 const db=getSupabaseAdmin();if(!db||!validReceiptId(id))throw new Error("Invalid SMS receipt.");
 const {data,error}=await db.from("tenant_sms_send_receipts").select(receiptColumns).eq("business_id",businessId).eq("account_sid",accountSid).eq("id",id).single();
 if(error||!data)throw new Error("SMS receipt not found.");return data as SmsReceipt;
}

export async function bindSmsReceipt(receipt:SmsReceipt,sid:string){
 if(!validMessageSid(sid))throw new Error("Invalid Twilio message SID.");
 const db=getSupabaseAdmin();if(!db)throw new Error("SMS storage is unavailable.");
 // A signed callback may bind the SID before the send response returns.
 const {data,error}=await db.from("tenant_sms_send_receipts").update({message_sid:sid,state:"accepted",failure_stage:null,updated_at:new Date().toISOString()})
  .eq("id",receipt.id).eq("business_id",receipt.business_id).eq("account_sid",receipt.account_sid).is("message_sid",null).select("id").maybeSingle();
 if(error)throw new Error("Could not save the accepted SMS SID.");
 if(data)return;
 const current=await getSmsReceipt(receipt.business_id,receipt.account_sid,receipt.id);
 if(current.message_sid!==sid)throw new Error("SMS receipt SID mismatch.");
}

export async function markSmsReceipt(receipt:SmsReceipt,state:"pending"|"rejected"|"reconciled",stage:string){
 const db=getSupabaseAdmin();if(!db)throw new Error("SMS storage is unavailable.");
 let query=db.from("tenant_sms_send_receipts").update({state,failure_stage:state==="reconciled"?null:stage,updated_at:new Date().toISOString()}).eq("id",receipt.id).eq("business_id",receipt.business_id).eq("account_sid",receipt.account_sid);
 if(state==="pending")query=query.neq("state","reconciled");
 if(receipt.message_sid)query=query.eq("message_sid",receipt.message_sid);
 else query=query.is("message_sid",null);
 const {error}=await query;if(error)throw new Error("Could not update SMS receipt.");
}

export async function persistSmsHistory(input:{businessId:string;sid:string;customerId:string|null;to:string;body:string;status:string;sourceType:string;sentAt:string;attachmentIds:string[]}){
 const db=getSupabaseAdmin();if(!db)throw new Error("SMS storage is unavailable.");
 const {data,error}=await db.rpc("persist_tenant_sms_history",{p_business_id:input.businessId,p_sid:input.sid,p_customer_id:input.customerId,p_recipient:input.to,p_body:input.body,p_status:input.status,p_source_type:input.sourceType,p_sent_at:input.sentAt,p_attachments:input.attachmentIds});
 if(error||!data)throw new Error("SMS history or attachments could not be saved.");return String(data);
}
