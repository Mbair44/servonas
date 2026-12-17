import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";

/** Called only by financially authorized, tenant-scoped retry actions. */
export async function prepareCompletedPaymentRetry(businessId:string,jobId:string):Promise<boolean>{
 const db=getSupabaseAdmin();
 if(!db)return false;
 const {data:operation,error}=await db.from("completed_job_payment_operations")
  .select("id,payment_id,provider_account_id,provider_payment_intent_id,status")
  .eq("business_id",businessId).eq("job_id",jobId).eq("obligation_key","completion_balance_v1").maybeSingle();
 if(error)return false;
 if(!operation||operation.status==="ready")return true;
 if(!["failed","canceled"].includes(operation.status)||!operation.provider_payment_intent_id)return false;
 try{
  const intent=await stripeClient().paymentIntents.retrieve(operation.provider_payment_intent_id,{}, {stripeAccount:operation.provider_account_id});
  if(intent.status!=="canceled")return false;
  const {data,error:retryError}=await db.rpc("prepare_p0_completed_payment_retry",{
   p_business_id:businessId,p_operation_id:operation.id,p_expected_payment_id:operation.payment_id,p_verified_intent:intent.id,
  });
  return !retryError&&data===true;
 }catch{return false;}
}
