import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import {refundCapturedPlatformFee} from "./pricing/applicationFeeRefunds";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {classifyMixedCheckoutSession,verifyMixedFullRefund} from "./mixedCheckoutEvidence";
import {verifyMixedStripeSession,type MixedPaymentState} from "./mixedCheckoutPaymentRecovery";

type Scope={businessId:string;bookingId:string};

function scopeParams(scope:Scope){return {p_business:scope.businessId,p_booking:scope.bookingId};}

export async function recordMixedReview(db:SupabaseClient,scope:Scope,reason:string){
 const {error}=await db.rpc("record_mixed_checkout_review",{...scopeParams(scope),p_reason:reason});
 if(error)throw Error("Mixed checkout recovery could not be recorded.");
}

export async function finalizeMixedInvoiceLater(db:SupabaseClient,scope:Scope,fingerprint:string){
 const {data,error}=await db.rpc("finalize_mixed_checkout_with_confirmation_event",{...scopeParams(scope),p_fingerprint:fingerprint,p_evidence:null});
 if(error||data!=="finalized")throw Error("Invoice-later checkout requires review.");
 scheduleBookingPush();
 return data;
}

export async function releaseMixedCheckout(db:SupabaseClient,scope:Scope,input:{
 reason:"staff_cancelled"|"never_submitted"|"stripe_expired";session?:string;account?:string;actor?:string;
}){
 const {data,error}=await db.rpc("release_mixed_checkout",{...scopeParams(scope),p_reason:input.reason,
  p_session:input.session??null,p_account:input.account??null,p_actor:input.actor??null});
 if(error)throw Error("This booking cannot be released until its payment is resolved.");
 return data;
}

export async function reconcileMixedStripeSession(db:SupabaseClient,stripe:Stripe,attempt:MixedPaymentState,account:string,sessionId:string){
 const scope={businessId:attempt.business_id,bookingId:attempt.booking_id};
 if(attempt.account_id!==account||(attempt.session_id&&attempt.session_id!==sessionId)){
  await recordMixedReview(db,scope,"payment_mismatch");
  throw Error("Stripe account or session does not match the mixed checkout.");
 }
 let session:Stripe.Checkout.Session;
 try{
  session=await stripe.checkout.sessions.retrieve(sessionId,{expand:["payment_intent.latest_charge.application_fee"]},{stripeAccount:account});
 }catch(error){
  await recordMixedReview(db,scope,"provider_verification_pending");
  throw error;
 }
 if(session.id!==sessionId){
  await recordMixedReview(db,scope,"payment_mismatch");
  throw Error("Retrieved Stripe session does not match the mixed checkout.");
 }

 try{
  const outcome=verifyMixedStripeSession(attempt,account,session);
  const saved=await db.rpc("attach_mixed_checkout_session",{...scopeParams(scope),p_session:sessionId,p_outcome:outcome});
  if(saved.error)throw Error("Could not attach verified Stripe session.");
 }catch(error){
  await recordMixedReview(db,scope,"payment_mismatch");
  throw error;
 }
 let result;
 try{result=classifyMixedCheckoutSession(attempt,account,session);}
 catch(error){
  await recordMixedReview(db,scope,"payment_mismatch");
  throw error;
 }
 if(result.kind==="expired")return releaseMixedCheckout(db,scope,{reason:"stripe_expired",session:sessionId,account});
 if(result.kind==="pending"){
  await recordMixedReview(db,scope,"session_pending");
  return "pending";
 }
 const {data,error}=await db.rpc("finalize_mixed_checkout_with_confirmation_event",{...scopeParams(scope),p_fingerprint:attempt.quote_fingerprint,p_evidence:result.evidence});
 if(error){
  await recordMixedReview(db,scope,"finalization_requires_review");
  throw Error("Verified mixed checkout payment needs reconciliation.");
 }
 if(data==="finalized")scheduleBookingPush();
 return data;
}

export async function verifyMixedRefundResolution(db:SupabaseClient,stripe:Stripe,scope:Scope,actor:string){
 const {data:attempt,error}=await db.from("mixed_checkout_payment_state").select("status,account_id,payment_id")
  .eq("business_id",scope.businessId).eq("booking_id",scope.bookingId).maybeSingle();
 if(error||!attempt)throw Error("Payment attempt is unavailable.");
 if(attempt.status==="refunded")return "refunded";
 if(attempt.status!=="refund_required"||!attempt.account_id||!attempt.payment_id)throw Error("This booking has no refund to verify.");
 const {data:payment}=await db.from("payments").select("provider_payment_intent_id,provider_charge_id,provider_account_id,amount_cents,currency")
  .eq("business_id",scope.businessId).eq("booking_id",scope.bookingId).eq("id",attempt.payment_id).maybeSingle();
 if(!payment?.provider_charge_id||!payment.provider_payment_intent_id||payment.provider_account_id!==attempt.account_id)
  throw Error("The refund charge could not be verified.");
 const options={stripeAccount:attempt.account_id};
 const [charge,refundPage]=await Promise.all([
  stripe.charges.retrieve(payment.provider_charge_id,{},options),
  stripe.refunds.list({charge:payment.provider_charge_id,limit:100},options),
 ]);
 const refunds=verifyMixedFullRefund({chargeId:payment.provider_charge_id,paymentIntentId:payment.provider_payment_intent_id,
  amountCents:payment.amount_cents,currency:payment.currency},charge,refundPage.data,refundPage.has_more);
 const {data:fee,error:feeError}=await db.from("platform_fee_reservations").select("id,state")
  .eq("business_id",scope.businessId).eq("provider_charge_id",charge.id).maybeSingle();
 if(feeError)throw Error("The platform fee could not be verified.");
 if(fee?.state==="captured"){
  for(const refund of refunds)await refundCapturedPlatformFee(db,stripe,{
   reservationId:fee.id,businessId:scope.businessId,connectedAccountId:attempt.account_id,
   providerRefundId:refund.id,customerRefundCents:refund.amount,eventId:`mixed-manual:${refund.id}`,
  });
 }
 const saved=await db.rpc("resolve_mixed_checkout_refund",{...scopeParams(scope),p_actor:actor,p_refunds:refunds});
 if(saved.error)throw Error("Refund or platform fee reconciliation is still required.");
 return saved.data;
}
