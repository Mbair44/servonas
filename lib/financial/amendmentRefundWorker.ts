export const AMENDMENT_REFUND_EXECUTION_ENABLED=false;
export type AmendmentRefundProvider={
 refunds:{create(input:{payment_intent:string;amount:number;metadata:Record<string,string>},options:{idempotencyKey:string}):Promise<{id:string;status?:string}>};
};
export type AmendmentRefundWorkerDeps={
 db:{rpc(name:string,args:Record<string,unknown>):Promise<{data:any;error:any}>;from(table:string):any};
 providerFactory:(accountId:string)=>AmendmentRefundProvider;
};

export async function processAmendmentRefundIntent(deps:AmendmentRefundWorkerDeps,input:{businessId:string;intentId:string}){
 // Jira #116 keeps all provider dispatch disabled until separately authorized.
 if(!AMENDMENT_REFUND_EXECUTION_ENABLED)return {status:"manual_review" as const,reason:"execution_disabled"};
 const claim=await deps.db.rpc("claim_booking_amendment_refund_intent",{p_business_id:input.businessId,p_intent_id:input.intentId});
 if(claim.error)throw new Error("Refund intent claim failed.");
 const intent=Array.isArray(claim.data)?claim.data[0]:claim.data;
 if(!intent)return{status:"manual_review" as const,reason:"missing_claim"};
 if(intent.status==="manual_review")return{status:"manual_review" as const,reason:"allocation_unavailable"};
 if(intent.status==="succeeded")return{status:"succeeded" as const,providerRefundId:null};
 const {data:payment}=await deps.db.from("payments").select("provider_payment_intent_id,currency").eq("id",intent.payment_id).eq("business_id",input.businessId).maybeSingle();
 const {data:account}=await deps.db.from("business_payment_accounts").select("provider_account_id,charges_enabled").eq("business_id",input.businessId).eq("provider","stripe").maybeSingle();
 if(!payment?.provider_payment_intent_id||!account?.provider_account_id||!account.charges_enabled){
  await deps.db.rpc("reconcile_invoice_refund",{p_business_id:input.businessId,p_refund_id:intent.id,p_status:"requires_action",p_provider_refund_id:null,p_failure_message:"Stripe Connect account or payment identity unavailable",p_completed_at:null});
  return{status:"manual_review" as const,reason:"provider_not_ready"};
 }
 try{
  const provider=deps.providerFactory(account.provider_account_id),refund=await provider.refunds.create({payment_intent:payment.provider_payment_intent_id,amount:Number(intent.allocation_cents),metadata:{servonas_kind:"invoice_refund",refund_id:intent.id,servonas_refund_intent_id:intent.id,business_id:input.businessId}}, {idempotencyKey:intent.provider_idempotency_key});
  if(refund.status&&refund.status!=="succeeded"){
   await deps.db.rpc("reconcile_invoice_refund",{p_business_id:input.businessId,p_refund_id:intent.id,p_status:"requires_action",p_provider_refund_id:refund.id,p_failure_message:`Provider refund status: ${refund.status}`,p_completed_at:null});
   return{status:"manual_review" as const,reason:"provider_requires_action"};
  }
  await deps.db.rpc("reconcile_invoice_refund",{p_business_id:input.businessId,p_refund_id:intent.id,p_status:"succeeded",p_provider_refund_id:refund.id,p_failure_message:null,p_completed_at:new Date().toISOString()});
  return{status:"succeeded" as const,providerRefundId:refund.id};
 }catch(error){
  const unknown=error instanceof Error&&/timeout|timed out|unknown|network/i.test(error.message);
  await deps.db.rpc("reconcile_invoice_refund",{p_business_id:input.businessId,p_refund_id:intent.id,p_status:unknown?"requires_action":"failed",p_provider_refund_id:null,p_failure_message:unknown?"Provider outcome is unknown; reconcile before retry.":"Provider refund failed",p_completed_at:null});
  return{status:unknown?"manual_review" as const:"failed" as const,reason:unknown?"unknown_provider_outcome":"provider_failed"};
 }
}
