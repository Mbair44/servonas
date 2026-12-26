import type Stripe from "stripe";

/** Classification uses the freshly retrieved intent in its owning account. */
export function classifyAutomaticPaymentIntent(intent:Pick<Stripe.PaymentIntent,"status"|"last_payment_error">) {
 const error=intent.last_payment_error;
 const evidence={
  errorCode:error?.code??null,
  declineCode:error?.decline_code??null,
  networkDeclineCode:error?.network_decline_code??null,
  reason:error?.message??null,
 };
 if(intent.status==="succeeded")return {kind:"succeeded" as const,evidence};
 if(intent.status==="canceled")return {kind:"canceled" as const,evidence};
 if(intent.status==="requires_action"||error?.code==="authentication_required")
  return {kind:"authentication" as const,evidence};
 if(intent.status==="processing")return {kind:"processing" as const,evidence};
 if(intent.status==="requires_payment_method"&&error&&
   (error.type==="card_error"||["payment_method_invalid","invalid_payment_method"].includes(String(error.code??"")))){
  const reason=evidence.declineCode==="insufficient_funds"?"insufficient_funds":
   evidence.declineCode==="expired_card"||evidence.errorCode==="expired_card"?"expired_card":
   ["payment_method_invalid","invalid_payment_method","incorrect_number"].includes(evidence.errorCode??"")?"invalid_payment_method":"declined";
  return {kind:"decline" as const,reason,evidence};
 }
 return {kind:"unknown" as const,evidence};
}

/** Only an intent explicitly created for this operation may be retired.
 * A failed confirmation alone leaves a requires_payment_method intent reusable.
 * Cancellation cannot collect funds. A race or provider error keeps the lock.
 */
export async function verifyAutomaticFailure(input:{
 stripe:Stripe; accountId:string; businessId:string; paymentId:string; intentId:string; amountCents:number; currency:string;
 onVerifiedDecline?:(evidence:ReturnType<typeof classifyAutomaticPaymentIntent>["evidence"])=>Promise<void>;
}) {
 const options={stripeAccount:input.accountId};
 let intent=await input.stripe.paymentIntents.retrieve(input.intentId,{},options);
 const metadata=intent.metadata;
 if(intent.id!==input.intentId||metadata.business_id!==input.businessId||
   metadata.payment_id!==input.paymentId||
   !["rental_completion_autopay","recurring_visit_autopay"].includes(metadata.servonas_kind))
  throw new Error("Automatic payment identity mismatch");
 if(intent.amount!==input.amountCents||intent.currency.toUpperCase()!==input.currency.toUpperCase())
  throw new Error("Automatic payment amount mismatch");
 const classification=classifyAutomaticPaymentIntent(intent);
 if(classification.kind==="decline"){
  // Preserve the error evidence from before cancellation, which can clear it.
  await input.onVerifiedDecline?.(classification.evidence);
  const retired=await input.stripe.paymentIntents.cancel(intent.id,{},{
   ...options,idempotencyKey:`jira183-retire:${input.paymentId}`,
  });
  if(retired.id!==intent.id||retired.status!=="canceled")
   throw new Error("Automatic payment retirement is unverified");
  intent=retired;
 }
 return {intent,classification,retired:intent.status==="canceled"&&
  (classification.kind==="decline"||classification.kind==="canceled")};
}
