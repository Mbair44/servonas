import type Stripe from "stripe";
import {schedulePaymentFailureDelivery} from "../paymentFailure/schedule";
import {verifyAutomaticFailure} from "./automaticPaymentOutcome";

type Db={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:any;error:any}>};

/** A failed verification leaves the existing quarantine and all claims intact. */
export async function reconcileAutomaticFailure(db:Db,input:{
 stripe:Stripe; businessId:string; accountId:string; paymentId:string; intentId:string;
 amountCents:number; currency:string; occurredAt:string|null; eventId?:string; actorId?:string;
}) {
 const verified=await verifyAutomaticFailure({...input,onVerifiedDecline:async e=>{
  const {data,error}=await db.rpc("record_automatic_decline_evidence",{
   p_business:input.businessId,p_payment:input.paymentId,p_account:input.accountId,
   p_intent:input.intentId,p_error:e.errorCode,p_decline:e.declineCode,p_network:e.networkDeclineCode,
   p_reason:e.reason,p_occurred:input.occurredAt,
  });
  if(error||data!==true)throw new Error("Decline evidence could not be preserved");
 }});
 if(verified.intent.amount!==input.amountCents||
   verified.intent.currency.toUpperCase()!==input.currency.toUpperCase())
  throw new Error("Automatic payment amount mismatch");
 if(!verified.retired)return false;
 const e=verified.classification.evidence;
 const {data,error}=await db.rpc("reconcile_retired_automatic_payment",{
  p_business:input.businessId,p_payment:input.paymentId,p_account:input.accountId,
  p_intent:input.intentId,p_error:e.errorCode,p_decline:e.declineCode,
  p_network:e.networkDeclineCode,p_reason:e.reason,p_occurred:input.occurredAt,p_actor:input.actorId??null,
  p_evidence:{source:"connected_account_retrieval",provider_status:"canceled",
   classification:verified.classification.kind,event_id:input.eventId??null},
 });
 if(error||data!==true)throw new Error("Automatic failure reconciliation was not applied");
 schedulePaymentFailureDelivery();
 return true;
}
