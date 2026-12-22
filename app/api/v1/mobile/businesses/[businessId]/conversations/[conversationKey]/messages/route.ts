import {requireMobileCustomerMessagingWorkspace,requireConfirmedMessagePersistence} from "@/lib/mobileCustomerMessaging";
import {mobileConversationKeySchema,mobileConversationMessagesDataSchema,mobileConversationListQuerySchema,sendConversationMessageRequestSchema,sendConversationMessageDataSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {replyToConversation} from "@/lib/customerMessages/service";
import {sendTenantTwilioMessage,TenantSmsError} from "@/lib/twilio/messageUsage";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
export const dynamic="force-dynamic";
type MessageRow={id:string;direction:string;body:string;status:string;received_at:string|null;sent_at:string|null;created_at:string};
const cursor=(value:string|undefined)=>{if(!value)return null;try{const item=JSON.parse(Buffer.from(value,"base64url").toString("utf8"));return typeof item?.at==="string"&&Number.isFinite(Date.parse(item.at))&&typeof item?.id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id)?item:null;}catch{return null;}};
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;conversationKey:string}>}){const requestId=newMobileRequestId();try{const {businessId,conversationKey}=await params,key=mobileConversationKeySchema.parse(decodeURIComponent(conversationKey)),query=mobileConversationListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams)),before=cursor(query.cursor);if(query.cursor&&!before)throw new MobileApiError("VALIDATION_FAILED","Invalid message cursor.",400);const context=await createMobileAuthorizationContext(request),workspace=await requireMobileCustomerMessagingWorkspace(context,businessId);const {data,error}=await context.supabase.rpc("mobile_customer_conversation_messages",{p_business_id:businessId,p_key:key,p_before_at:before?.at??null,p_before_id:before?.id??null,p_limit:query.limit+1});if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Messages are temporarily unavailable.",503,true);const rows=(data??[]) as MessageRow[],page=rows.slice(0,query.limit),ids=page.map(row=>row.id);const attachments=ids.length?await context.supabase.from("customer_message_attachments").select("id,message_id,content_type,file_size_bytes,processing_status").eq("business_id",businessId).in("message_id",ids).order("ordinal"): {data:[],error:null};if(attachments.error)throw new MobileApiError("SERVICE_UNAVAILABLE","Message attachments are temporarily unavailable.",503,true);const by=new Map<string,any[]>();for(const item of attachments.data??[])by.set(item.message_id,[...(by.get(item.message_id)??[]),item]);const items=page.map(row=>({id:row.id,direction:row.direction,body:row.body,status:row.status,occurredAt:row.received_at??row.sent_at??row.created_at,attachments:(by.get(row.id)??[]).map(item=>({id:item.id,contentType:item.content_type,fileSizeBytes:item.file_size_bytes,processingStatus:item.processing_status}))}));const last=page.at(-1);const nextCursor=rows.length>query.limit&&last?Buffer.from(JSON.stringify({at:last.created_at,id:last.id})).toString("base64url"):null;return mobileSuccess(mobileConversationMessagesDataSchema.parse({workspace,key,items,nextCursor}),requestId);}catch(error){return handleMobileApiError(error,requestId);}}
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;conversationKey:string}>}) {
 const requestId=newMobileRequestId();
 try {
  const {businessId,conversationKey}=await params;
  const key=mobileConversationKeySchema.safeParse(conversationKey);
  const input=sendConversationMessageRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!key.success||!input.success)throw new MobileApiError("VALIDATION_FAILED","Invalid conversation or message.",400);
  const context=await createMobileAuthorizationContext(request);
  await requireMobileCustomerMessagingWorkspace(context,businessId);
  const db=getSupabaseAdmin();
  if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Messaging is temporarily unavailable.",503,true);
  const result=await replyToConversation(db,businessId,{key:key.data,body:input.data.body,attachmentIds:input.data.attachmentIds,requestId:input.data.idempotencyKey,attachmentOwnerId:context.user.id},sendTenantTwilioMessage);
  requireConfirmedMessagePersistence(result);
  return mobileSuccess(sendConversationMessageDataSchema.parse({messageId:result.id,status:result.status,submitted:true,uncertain:false}),requestId);
 } catch(error) {
  if(error instanceof TenantSmsError&&error.messageSid)
   return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED","Twilio accepted this message but confirmation is uncertain. Refresh before sending again.",409),requestId);
  if(error instanceof Error&&/pending|uncertain|already used|message accepted/i.test(error.message))
   return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED","This message request is pending or uncertain. Refresh before sending again.",409),requestId);
  if(error instanceof TenantSmsError)
   return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED",error.message.slice(0,500),409),requestId);
  return handleMobileApiError(error,requestId);
 }
}
