import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {captureReservedPlatformFee,releaseReservedPlatformFee} from "./feeLifecycle.ts";

// Card failures are retryable. Only verified terminal outcomes can release a reservation.
export async function processFeeIntentWebhook(db:SupabaseClient,stripe:Stripe,event:Stripe.Event){
 const intent=event.data.object as Stripe.PaymentIntent;
 const reservationId=intent.metadata?.servonas_fee_reservation_id;
 const accountId=typeof event.account==="string"?event.account:null;
 if(!reservationId||!accountId)return;
 if(event.type==="payment_intent.succeeded"){
  const verified=await stripe.paymentIntents.retrieve(intent.id,{expand:["latest_charge.application_fee"]},{stripeAccount:accountId});
  if(verified.status!=="succeeded")throw new Error("Payment success could not be verified.");
  const charge=typeof verified.latest_charge==="object"?verified.latest_charge as Stripe.Charge:null;
  const applicationFee=charge&&typeof charge.application_fee==="object"?charge.application_fee:null;
  if(!charge?.id)throw new Error("Charge could not be verified.");
  const {data:reservation,error}=await db.from("platform_fee_reservations").select("business_id,reserved_fee_cents")
   .eq("id",reservationId).maybeSingle();
  if(error||!reservation)throw new Error("Fee reservation is unavailable.");
  const {data:account,error:accountError}=await db.from("business_payment_accounts").select("provider_account_id")
   .eq("business_id",reservation.business_id).eq("provider","stripe").maybeSingle();
  if(accountError||account?.provider_account_id!==accountId||
   (!applicationFee&&reservation.reserved_fee_cents!==0))throw new Error("Application fee ownership could not be verified.");
  await captureReservedPlatformFee(db,{reservationId,paymentIntentId:verified.id,chargeId:charge.id,
   applicationFeeId:applicationFee?.id??null,applicationFeeCents:applicationFee?.amount??0,eventId:event.id});
 }else if(event.type==="payment_intent.canceled"){
  const verified=await stripe.paymentIntents.retrieve(intent.id,{}, {stripeAccount:accountId});
  const sessions=await stripe.checkout.sessions.list({payment_intent:intent.id,limit:100},{stripeAccount:accountId});
  if(verified.status==="canceled"&&!sessions.has_more&&sessions.data.length===0)
   await releaseReservedPlatformFee(db,{reservationId,eventId:event.id,reason:event.type});
 }
}
export function isTerminalUnpaidCheckout(session:Stripe.Checkout.Session){
 const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
 return session.status==="expired"&&session.payment_status==="unpaid"&&
  (!session.payment_intent||Boolean(intent&&["canceled","requires_payment_method"].includes(intent.status)));
}
