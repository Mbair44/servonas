import {stripePaymentsReady} from "./stripeConnect";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {releaseReservedPlatformFee} from "./pricing/feeLifecycle";
import {preparePlatformFee} from "./pricing/platformFeeEngine";
import {associatePaymentAllocationCheckout,persistPaymentAllocation} from "./pricing/persistPaymentAllocation";
import {recoverMixedCheckout,type MixedPaymentState} from "./mixedCheckoutPaymentRecovery";
import {logCheckoutStage} from "./checkoutObservability";

/** Internal adapter. Public checkout remains gated. Origins must come from
 * the existing server-verified checkout return-origin resolver. */
export async function startOrRecoverMixedStripe(db:SupabaseClient,stripe:Stripe,input:{
 businessId:string;bookingId:string;successUrl:string;cancelUrl:string;attemptId?:string;
}){
 const {data,error}=await db.from("mixed_checkout_payment_state").select("*")
  .eq("business_id",input.businessId).eq("booking_id",input.bookingId).single();
 if(error||!data)throw Error("Accepted mixed checkout could not be loaded.");
 const state=data as MixedPaymentState;
 const attemptId=input.attemptId;
 const paymentKey=state.stripe_key;
 async function assertConnectedAccount(){
  const {data:account,error}=await db.from("business_payment_accounts")
   .select("provider_account_id,onboarding_status,charges_enabled,payouts_enabled")
   .eq("business_id",state.business_id).eq("provider","stripe").maybeSingle();
  if(error||!account||account.provider_account_id!==state.account_id||!stripePaymentsReady(account))
   throw Error("The accepted Stripe account is unavailable.");
 }
 return recoverMixedCheckout(state,{
  now:Date.now,
  prepare:async current=>{
   const {data:booking,error}=await db.from("bookings").select("status").eq("business_id",current.business_id).eq("id",current.booking_id).single();
   if(error||booking?.status!=="pending_payment"||!current.account_id)throw Error("Mixed booking is not payable.");
   await assertConnectedAccount();
   const quote=current.accepted_quote;
   const expiresAt=Math.floor(Date.parse(current.created_at)/1000)+3600;
   if(expiresAt-Math.floor(Date.now()/1000)<1800)throw Error("This mixed payment attempt needs reconciliation.");
   const fee=await preparePlatformFee(db,{businessId:current.business_id,idempotencyKey:paymentKey,
    allocation:{eligibleAmountCents:quote.depositCents,excludedAmountCents:0,reason:"allocation_v1"},expiresAt:new Date(expiresAt*1000).toISOString()});
   const allocation=quote.paymentAllocation;
   if(!allocation||allocation.currency!==quote.currency||allocation.expectedPaymentCents!==quote.depositCents||
     allocation.flow!=="public_rental_checkout")throw Error("Accepted payment allocation does not reconcile.");
   const persisted=await persistPaymentAllocation(db,{businessId:current.business_id,paymentKey,sourceReference:`booking:${current.booking_id}`,allocation});
   const params:Stripe.Checkout.SessionCreateParams={
    mode:"payment",payment_method_types:["card"],customer_creation:"always",expires_at:expiresAt,
    success_url:input.successUrl,cancel_url:input.cancelUrl,
    line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:quote.depositCents,product_data:{name:"Rental booking payment"}}}],
    metadata:{mixed_booking_id:current.booking_id,mixed_quote_fingerprint:current.quote_fingerprint,business_id:current.business_id,
     ...(fee.reservationId?{servonas_fee_reservation_id:fee.reservationId}:{}),...(persisted?.id?{mixed_allocation_id:persisted.id}:{})},
    payment_intent_data:{
     ...(fee.applicationFeeCents?{application_fee_amount:fee.applicationFeeCents}:{}),
     metadata:{mixed_booking_id:current.booking_id,business_id:current.business_id,
      ...(fee.reservationId?{servonas_fee_reservation_id:fee.reservationId}:{})},
    },
   };
   const frozen=await db.rpc("freeze_mixed_checkout_session",{p_business:current.business_id,p_booking:current.booking_id,p_parameters:params});
   if(frozen.error||!frozen.data){
    if(fee.reservationId){
     const {data:latest}=await db.from("mixed_checkout_payment_state").select("status,submitted_at")
      .eq("business_id",current.business_id).eq("booking_id",current.booking_id).maybeSingle();
     if(latest?.status==="released"&&!latest.submitted_at)await releaseReservedPlatformFee(db,{
      reservationId:fee.reservationId,eventId:`mixed:${current.booking_id}`,reason:"never_submitted",
     });
    }
    throw Error("Stripe session parameters could not be recorded.");
   }
   if(attemptId)logCheckoutStage("payment_state_persisted",{attemptId,businessId:current.business_id,bookingId:current.booking_id,outcome:"submitted"});
   return frozen.data as MixedPaymentState;
  },
  create:async (params,account,key)=>{
   const {data:booking,error}=await db.from("bookings").select("status").eq("business_id",state.business_id).eq("id",state.booking_id).single();
   if(error||booking?.status!=="pending_payment")throw Error("Reservation needs reconciliation before payment.");
   await assertConnectedAccount();
   if(attemptId)logCheckoutStage("stripe_session_started",{attemptId,businessId:state.business_id,bookingId:state.booking_id});
   return stripe.checkout.sessions.create(params,{stripeAccount:account,idempotencyKey:key});
  },
  retrieve:(id,account)=>stripe.checkout.sessions.retrieve(id,{}, {stripeAccount:account}),
  attach:async (current,sessionId,outcome)=>{
   const saved=await db.rpc("attach_mixed_checkout_session",{p_business:current.business_id,p_booking:current.booking_id,p_session:sessionId,p_outcome:outcome});
   if(saved.error)throw Error("Stripe session needs reconciliation.");
   const allocation=await db.from("platform_payment_allocations").select("id").eq("business_id",current.business_id).eq("payment_key",paymentKey).maybeSingle();
   if(allocation.error)throw Error("Payment allocation needs reconciliation.");
   await associatePaymentAllocationCheckout(db,{allocationId:allocation.data?.id??null,businessId:current.business_id,checkoutSessionId:sessionId});
  },
 });
}
