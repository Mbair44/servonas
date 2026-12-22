import {sendConversationMessageRequestSchema,sendConversationMessageDataSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {requireAssignedJobCustomer,sendCustomerMessageToActiveChannel} from "@/lib/mobileCustomerMessaging";
import {normalizePhone} from "@/lib/customerMessages/model";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {TenantSmsError} from "@/lib/twilio/messageUsage";
export const dynamic="force-dynamic";
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;jobId:string}>}){
 const requestId=newMobileRequestId();
 try{const {businessId,jobId}=await params,context=await createMobileAuthorizationContext(request);
 const customer=await requireAssignedJobCustomer(context,businessId,jobId);
 const input=sendConversationMessageRequestSchema.safeParse(await request.json().catch(()=>null));
 if(!input.success||!customer.phone)throw new MobileApiError("VALIDATION_FAILED","A valid customer phone and message are required.",400);
 const db=getSupabaseAdmin();if(!db)throw new MobileApiError("SERVICE_UNAVAILABLE","Messaging is unavailable.",503,true);
 const result=await sendCustomerMessageToActiveChannel(db,businessId,context.user.id,{customerId:customer.id,phone:normalizePhone(customer.phone)},input.data);
 return mobileSuccess(sendConversationMessageDataSchema.parse({messageId:result.id,status:result.status,submitted:true,uncertain:false}),requestId);
 }catch(error){
 if(error instanceof TenantSmsError&&error.messageSid)return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED","Submission is uncertain. Do not resend until the office verifies delivery.",409),requestId);
 if(error instanceof Error&&/pending|uncertain|already used|message accepted/i.test(error.message))return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED","Submission is uncertain. Do not resend until the office verifies delivery.",409),requestId);
 if(error instanceof TenantSmsError)return handleMobileApiError(new MobileApiError("PRECONDITION_FAILED",error.message.slice(0,500),409),requestId);
 return handleMobileApiError(error,requestId);
 }
}
