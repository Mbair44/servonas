import type {SupabaseClient} from "@supabase/supabase-js";
import type {AmendmentRefundProvider} from "./amendmentRefundWorker";

// Requires a reviewed code change and separate operational authorization.
export const REFUND_EXECUTION_ENABLED=false;

export async function processReviewedRefund(deps:{
 db:SupabaseClient;providerFactory:(account:string)=>AmendmentRefundProvider;
},input:{businessId:string;requestId:string}){
 if(!REFUND_EXECUTION_ENABLED)return {status:"disabled" as const};
 const {data,error}=await deps.db.rpc("claim_reviewed_refund",{p_business:input.businessId,p_request:input.requestId});
 if(error)throw Error("Refund claim failed.");
 const claim=data?.[0];
 if(!claim)return {status:"unclaimed" as const};
 try{
  const refund=await deps.providerFactory(claim.account_id).refunds.create({
   payment_intent:claim.payment_intent,amount:Number(claim.amount_cents),
   metadata:{servonas_kind:"invoice_refund",refund_id:claim.refund_id},
  },{idempotencyKey:claim.idempotency_key});
  const status=refund.status==="succeeded"?"succeeded":refund.status==="failed"?"failed":
   refund.status==="canceled"?"canceled":refund.status==="requires_action"?"requires_action":"pending";
  const result=await deps.db.rpc("reconcile_reviewed_booking_refund",{
   p_business:input.businessId,p_refund:claim.refund_id,p_account:claim.account_id,
   p_provider_refund:refund.id,p_status:status,p_failure:null,
  });
  if(result.error)throw Error("Refund reconciliation failed.");
  return {status};
 }catch{
  const retry=await deps.db.rpc("release_reviewed_refund_retry",{
   p_business:input.businessId,p_request:input.requestId,p_lease:claim.lease,
  });
  if(retry.error)throw Error("Refund outcome requires review.");
  return {status:"retry" as const};
 }
}
