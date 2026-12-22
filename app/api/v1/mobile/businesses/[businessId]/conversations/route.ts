import {mobileConversationListDataSchema,mobileConversationListQuerySchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {requireMobileCustomerMessagingWorkspace} from "@/lib/mobileCustomerMessaging";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
export const dynamic="force-dynamic";
type Cursor={at:string;id:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function decode(value:string|undefined):Cursor|null{
 if(!value)return null;
 try{const item=JSON.parse(Buffer.from(value,"base64url").toString("utf8"));return typeof item?.at==="string"&&Number.isFinite(Date.parse(item.at))&&typeof item?.id==="string"&&uuid.test(item.id)?item:null;}catch{return null;}
}
export async function GET(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId}=await params,url=new URL(request.url),q=(url.searchParams.get("q")??"").trim();
  const unread=url.searchParams.get("unread")??"false";
  url.searchParams.delete("q");url.searchParams.delete("unread");
  const parsed=mobileConversationListQuerySchema.safeParse(Object.fromEntries(url.searchParams));
  if(!parsed.success||q.length>100||!["true","false"].includes(unread))throw new MobileApiError("VALIDATION_FAILED","Invalid conversation filters.",400);
  const cursor=decode(parsed.data.cursor);
  if(parsed.data.cursor&&!cursor)throw new MobileApiError("VALIDATION_FAILED","Invalid conversation cursor.",400);
  const context=await createMobileAuthorizationContext(request),workspace=await requireMobileCustomerMessagingWorkspace(context,businessId);
  const {data,error}=await context.supabase.rpc("mobile_search_customer_conversations",{
   p_business_id:businessId,p_query:q,p_unread:unread==="true",p_before_at:cursor?.at??null,p_before_id:cursor?.id??null,p_limit:parsed.data.limit+1
  });
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Messages are temporarily unavailable.",503,true);
  const rows=(data??[]) as any[],hasMore=rows.length>parsed.data.limit,page=rows.slice(0,parsed.data.limit);
  const items=page.map(row=>({key:row.conversation_key,displayName:row.display_name,phoneNumber:row.phone_number,
   latestPreview:row.latest_preview??"",latestAt:row.latest_at,latestDirection:row.latest_direction,unreadCount:Number(row.unread_count??0)}));
  const last=page.at(-1);
  const nextCursor=hasMore&&last?Buffer.from(JSON.stringify({at:last.latest_at,id:last.latest_id})).toString("base64url"):null;
  return mobileSuccess(mobileConversationListDataSchema.parse({workspace,items,nextCursor}),requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
