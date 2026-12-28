import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";

/** Retire only after Stripe proves the exact claimed session is unpaid and terminal. */
export async function supersedeRentalDepositCheckout(db:SupabaseClient,stripe:Stripe,input:{
 businessId:string;bookingId:string;account:string;amount:number;
}){
 const {data,error}=await db.rpc("claim_rental_deposit_attempt",{
  p_business:input.businessId,p_booking:input.bookingId,p_account:input.account,p_amount:input.amount
 });
 const attempt=Array.isArray(data)?data[0]:data;
 if(error||!attempt)throw Error("The deposit is locked for payment review.");
 if(!attempt.session_id)return;
 const options={stripeAccount:input.account};
 const retrieve=()=>stripe.checkout.sessions.retrieve(attempt.session_id,{expand:["payment_intent"]},options);
 let session=await retrieve();
 const matches=()=>session.mode==="payment"&&session.currency==="usd"&&session.amount_total===input.amount&&
  session.metadata?.booking_id===input.bookingId&&session.metadata?.business_id===input.businessId&&
  session.metadata?.payment_kind==="rental_deposit_request";
 const safeIntent=()=>!session.payment_intent||(typeof session.payment_intent==="object"&&
  ["requires_payment_method","canceled"].includes(session.payment_intent.status));
 if(!matches()||session.payment_status!=="unpaid"||!safeIntent())throw Error("The previous checkout requires payment review.");
 if(session.status==="open")await stripe.checkout.sessions.expire(session.id,{},options);
 session=await retrieve();
 if(!matches()||session.status!=="expired"||session.payment_status!=="unpaid"||!safeIntent())
  throw Error("The previous checkout is not confirmed expired and unpaid.");
 const fee=attempt.fee_reservation_id??session.metadata?.servonas_fee_reservation_id??null;
 const retired=await db.rpc("retire_rental_deposit_attempt",{p_business:input.businessId,p_booking:input.bookingId,
  p_attempt:attempt.id,p_session:session.id,p_fee:fee});
 if(retired.error||!retired.data)throw Error("The previous checkout could not be retired. Retry or review payment.");
}
