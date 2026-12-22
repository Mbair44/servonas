import {assertCanAccess} from "./entitlements/service";
import {MobileApiError,requireMobileWorkspace,requireMobileJobAssignment,type MobileAuthorizationContext} from "./mobileApi";
import {canAccessCustomerMessaging} from "./mobileConversationAccess";
import {normalizePhone} from "./customerMessages/model";
import {loadInbox,replyToConversation} from "./customerMessages/service";
import type {SupabaseClient} from "@supabase/supabase-js";
import {sendTenantTwilioMessage} from "./twilio/messageUsage";

export async function requireMobileCustomerMessagingWorkspace(context:MobileAuthorizationContext,businessId:string){
 const workspace=requireMobileWorkspace(context,businessId);
 if(!canAccessCustomerMessaging(workspace.membershipRole))
  throw new MobileApiError("FORBIDDEN","Office messaging access is required.",403);
 try{await assertCanAccess(context.supabase,businessId,"sms_messaging");}
 catch{throw new MobileApiError("FORBIDDEN","Messaging requires an eligible subscription.",403);}
 const {data,error}=await context.supabase.rpc("can_access_customer_messaging",{p_business_id:businessId});
 if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Messaging authorization is unavailable.",503,true);
 if(data!==true)throw new MobileApiError("FORBIDDEN","Messaging access has been revoked.",403);
 return workspace;
}

/** Assigned-job communication is limited to the job's customer and never grants inbox/history access. */
export async function requireAssignedJobCustomer(context:MobileAuthorizationContext,businessId:string,jobId:string){
 await requireMobileJobAssignment(context,businessId,jobId);
 const {data:job,error}=await context.supabase.from("jobs").select("customer_id").eq("business_id",businessId).eq("id",jobId).eq("is_deleted",false).maybeSingle();
 if(error||!job?.customer_id)throw new MobileApiError("NOT_FOUND","Assigned job customer not found.",404);
 const {data:customer,error:customerError}=await context.supabase.from("customers")
  .select("id,phone,secondary_phone,phone_normalized").eq("business_id",businessId).eq("id",job.customer_id).eq("is_deleted",false).maybeSingle();
 if(customerError||!customer)throw new MobileApiError("NOT_FOUND","Assigned job customer not found.",404);
 return customer;
}

export function requireConfirmedMessagePersistence<T extends object>(result:T):T{
 if("persistenceWarning" in result&&result.persistenceWarning)
  throw new MobileApiError("PRECONDITION_FAILED",String(result.persistenceWarning),409);
 return result;
}

export async function requireActiveCustomerMessagingPhone(db:SupabaseClient,businessId:string,customerId:string,phone:string){
 const {data,error}=await db.from("customer_contact_channels").select("id").eq("business_id",businessId)
  .eq("customer_id",customerId).eq("channel_type","phone").eq("normalized_value",phone).eq("is_active",true).limit(1);
 if(error||!data?.length)throw new MobileApiError("FORBIDDEN","The phone number is not an active customer channel for this customer.",403);
}

export async function sendCustomerMessageToActiveChannel(db:SupabaseClient,businessId:string,userId:string,
 target:{customerId:string;phone:string},input:{body:string;idempotencyKey:string;attachmentIds:string[]},requireActiveChannel=false){
 const {data:customer,error}=await db.from("customers").select("id,phone,secondary_phone,phone_normalized")
  .eq("business_id",businessId).eq("id",target.customerId).eq("is_deleted",false).eq("is_active",true).maybeSingle();
 const phone=normalizePhone(target.phone);
 const phones=[customer?.phone,customer?.secondary_phone,customer?.phone_normalized].filter((v):v is string=>typeof v==="string"&&!!v).map(normalizePhone);
 if(error||!customer||!/^\+[1-9]\d{7,14}$/.test(phone)||!phones.includes(phone))
  throw new MobileApiError("FORBIDDEN","The phone number is not a current number for this customer.",403);
 if(requireActiveChannel)await requireActiveCustomerMessagingPhone(db,businessId,customer.id,phone);
 // The canonical service uses the existing thread's latest destination. Never silently redirect a selected number.
 const key="customer:"+customer.id,existing=(await loadInbox(db,businessId)).find(t=>t.key===key);
 if(existing&&normalizePhone(existing.phone)!==phone)
  throw new MobileApiError("CONFLICT","This conversation uses a different phone number. Open the existing conversation.",409);
 const result=await replyToConversation(db,businessId,{key,body:input.body,requestId:input.idempotencyKey,
  attachmentIds:input.attachmentIds,attachmentOwnerId:userId,target:{customerId:customer.id,phone}},sendTenantTwilioMessage);
 return requireConfirmedMessagePersistence(result);
}
