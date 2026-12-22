import {sendConversationMessageRequestSchema,sendConversationMessageDataSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {requireMobileCustomerMessagingWorkspace,sendCustomerMessageToActiveChannel} from "@/lib/mobileCustomerMessaging";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {TenantSmsError} from "@/lib/twilio/messageUsage";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const dynamic="force-dynamic";
export async function POST(request:Request,{params}:{params:Promise<{businessId:string}>}){
 const requestId=newMobileRequestId();
 try{const {businessId}=await params,context=await createMobileAuthorizationContext(request);
 await requireMobileCustomerMessagingWorkspace(context,businessId);
 const raw=await request.json().catch(()=>null),message=sendConversationMessageRequestSchema.safeParse(raw?.message);
 if(!raw||typeof raw.customerId!=="string"||!uuid.test(raw.customerId)||typeof raw.phone!=="string"||!/^\+[1-9]\d{7,14}$/.test(raw.phone)||!message.success)throw new MobileApiError("VALIDATION_FAILED","Invalid customer or message.",400);
 const db=getSupabaseAdmin();if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Messaging is unavailable.",503,true);
 const result=await sendCustomerMessageToActiveChannel(db,businessId,context.user.id,{customerId:raw.customerId,phone:raw.phone},message.data,true);
 return mobileSuccess(sendConversationMessageDataSchema.parse({messageId:result.id,status:result.status,submitted:true,uncertain:false}),requestId);
 }catch(error){
  if(error instanceof TenantSmsError&&error.messageSid)return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED","Submission is uncertain. Refresh before sending again.",409),requestId);
  if(error instanceof Error&&/pending|uncertain|already used|message accepted/i.test(error.message))return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED","Submission is uncertain. Refresh before sending again.",409),requestId);
  if(error instanceof TenantSmsError)return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED",error.message.slice(0,500),409),requestId);
  return handleMobileApiError(error,requestId);
 }
}
