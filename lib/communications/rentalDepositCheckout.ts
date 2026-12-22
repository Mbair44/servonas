import type {SupabaseClient} from "@supabase/supabase-js";
import type Stripe from "stripe";
import {revokeRentalDepositSessions} from "./rentalDepositRevocation.ts";
import {persistPaymentAllocation,associatePaymentAllocationCheckout} from "../pricing/persistPaymentAllocation.ts";
import {combinedEligibleAllocation} from "../pricing/paymentAllocation.ts";
import {preparePlatformFee} from "../pricing/platformFeeEngine.ts";

export class DepositCheckoutError extends Error {
 code:string;
 constructor(code:string,message:string){super(message);this.code=code;}
}

type Attempt={id:string;account_id:string;amount_cents:number;session_id:string|null;create_params:Stripe.Checkout.SessionCreateParams|null;fee_reservation_id:string|null;created_at:string};
type Booking={id:string;business_id:string;booking_number:number;total_cents:number;discount_cents?:number;deposit_cents:number;amount_paid_cents:number|null;payment_request_expires_at:string|null;payment_request_never_expires:boolean};
const retry=()=>new DepositCheckoutError("checkout_pending","The payment link is being reconciled. Retry shortly; contact support if this continues.");
const paid=()=>new DepositCheckoutError("deposit_paid","This deposit is already paid or the booking changed. Refresh the booking.");

export async function ensureRentalDepositCheckout(db:SupabaseClient,stripe:Stripe,b:Booking,account:string,options:{deadline:Date|null;site:string;customerEmail?:string|null;authorized?:{token:string}}){
 const amount=Number(b.deposit_cents)-Number(b.amount_paid_cents??0);
 if(!Number.isSafeInteger(amount)||amount<=0)throw paid();
 const args={p_business:b.business_id,p_booking:b.id};
 for(let iteration=0;iteration<5;iteration++){
  const claim=await db.rpc("claim_rental_deposit_attempt",{...args,p_account:account,p_amount:amount});
  if(claim.error){
   if(String(claim.error.message).includes("requires reconciliation")){
    await revokeRentalDepositSessions(db,stripe,{businessId:b.business_id,bookingId:b.id}).catch(()=>undefined);
    throw new DepositCheckoutError("reconciliation_required","This deposit needs payment reconciliation. Contact support before requesting another payment.");
   }
   if(claim.error.code==="P0001"&&String(claim.error.message).includes("Deposit is paid"))throw paid();
   throw retry();
  }
  const a=(Array.isArray(claim.data)?claim.data[0]:claim.data) as Attempt|null;
  if(!a)throw retry();
  const key=`rental-deposit:${a.id}`;
  let session:Stripe.Checkout.Session;
  let managed=Boolean(a.create_params);
  if(a.session_id){
   try{session=await stripe.checkout.sessions.retrieve(a.session_id,{expand:["payment_intent"]}, {stripeAccount:account});}catch{throw retry();}
   if(session.metadata?.payment_kind!=="rental_deposit_request"||session.metadata?.booking_id!==b.id||session.metadata?.business_id!==b.business_id||session.currency!=="usd"||session.amount_total!==amount)
    throw new DepositCheckoutError("checkout_mismatch","The existing payment link needs support reconciliation.");
   if(session.payment_status==="paid"||session.status==="complete")throw paid();
   const authorized=session.metadata?.final_payment_authorized==="true";
   const needsAuthorization=Boolean(options.authorized&&!authorized);
   if(session.status==="open"&&session.url&&!needsAuthorization&&Number(session.expires_at)*1000>Date.now()){
    // Reuse the exact session. The booking deadline is independent of Stripe's short TTL.
   }else{
    if(session.status==="open"){
     try{session=await stripe.checkout.sessions.expire(session.id,{}, {stripeAccount:account,idempotencyKey:`${key}:expire`});}catch{throw retry();}
    }
    if(session.status!=="expired"||session.payment_status!=="unpaid")throw retry();
    // Expiration alone is insufficient if the underlying intent is still processing.
    try{session=await stripe.checkout.sessions.retrieve(session.id,{expand:["payment_intent"]},{stripeAccount:account});}catch{throw retry();}
    const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
    if(session.status!=="expired"||session.payment_status!=="unpaid"||
       (session.payment_intent&&(!intent||!["canceled","requires_payment_method"].includes(intent.status))))throw retry();
    const feeId=a.fee_reservation_id??session.metadata?.servonas_fee_reservation_id??null;
    const retired=await db.rpc("retire_rental_deposit_attempt",{...args,p_attempt:a.id,p_session:session.id,p_fee:feeId});
    if(retired.error||!retired.data)continue;
    continue;
   }
  }else{
   // Stripe can prune idempotency keys after 24 hours. Never recreate an unresolved attempt beyond that window.
   if(Date.now()-new Date(a.created_at).getTime()>23*60*60*1000)throw retry();
   let params=a.create_params;
   if(!params){
    const allocation=await persistPaymentAllocation(db,{businessId:b.business_id,paymentKey:key,sourceReference:`booking:${b.id}`,allocation:combinedEligibleAllocation("payment_link",amount,"USD")});
    void allocation;
    const fee=await preparePlatformFee(db,{businessId:b.business_id,idempotencyKey:key,allocation:{eligibleAmountCents:amount,excludedAmountCents:0,reason:"allocation_v1"},expiresAt:new Date(new Date(a.created_at).getTime()+60*60*1000).toISOString()});
    const createdMs=new Date(a.created_at).getTime();
    const proposed:Stripe.Checkout.SessionCreateParams={mode:"payment",customer_email:options.customerEmail||undefined,payment_method_types:["card"],
     ...(options.authorized?{customer_creation:"always" as const}:{}),
     line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:amount,product_data:{name:`Required rental deposit · Booking #${b.booking_number}`}}}],
     success_url:options.authorized?`${options.site}/manage-booking/${options.authorized.token}?payment=processing`:`${options.site}/success?session_id={CHECKOUT_SESSION_ID}`,
     cancel_url:options.authorized?`${options.site}/manage-booking/${options.authorized.token}?payment=cancelled`:`${options.site}/manage-booking`,
     expires_at:Math.floor(createdMs/1000)+3600,
     metadata:{booking_id:b.id,business_id:b.business_id,booking_number:String(b.booking_number),payment_kind:"rental_deposit_request",deposit_cents:String(amount),total_cents:String(b.total_cents),discount_cents:String(b.discount_cents??0),payment_request_expires_at:options.deadline?.toISOString()??"never",
      ...(fee.reservationId?{servonas_fee_reservation_id:fee.reservationId}:{}),
      ...(options.authorized?{final_payment_authorized:"true",final_payment_authorized_at:a.created_at,final_payment_authorization_version:"assisted_rental_v1"}:{})},
     payment_intent_data:{...(options.authorized?{setup_future_usage:"off_session" as const}:{}),...(fee.applicationFeeCents?{application_fee_amount:fee.applicationFeeCents}:{}),...(fee.reservationId?{metadata:{servonas_fee_reservation_id:fee.reservationId,business_id:b.business_id}}:{})}};
    const saved=await db.from("rental_deposit_checkout_attempts").update({create_params:proposed,fee_reservation_id:fee.reservationId}).eq("id",a.id).eq("business_id",b.business_id).is("create_params",null).is("retired_at",null);
    if(saved.error)throw retry();
    const read=await db.from("rental_deposit_checkout_attempts").select("create_params").eq("id",a.id).eq("business_id",b.business_id).is("retired_at",null).maybeSingle();
    if(read.error||!read.data?.create_params)throw retry();
    params=read.data.create_params as Stripe.Checkout.SessionCreateParams;
   }
   managed=true;
   try{
    session=await stripe.checkout.sessions.create(params,{stripeAccount:account,idempotencyKey:key});
    // Idempotent responses can describe a session that has since expired or been paid.
    session=await stripe.checkout.sessions.retrieve(session.id,{expand:["payment_intent"]},{stripeAccount:account});
   }catch{throw retry();}
   // Persist the Stripe identity before any subsequent action, including allocation association.
   const saved=await db.rpc("finish_rental_deposit_attempt",{...args,p_attempt:a.id,p_session:session.id,p_deadline:options.deadline?.toISOString()??null,p_never:options.deadline===null,p_update_deadline:!options.authorized});
   if(saved.error||!saved.data){
    await revokeRentalDepositSessions(db,stripe,{businessId:b.business_id,bookingId:b.id}).catch(()=>undefined);
    // A paid or changed booking must not retain a newly created collectible session.
    try{await stripe.checkout.sessions.expire(session.id,{}, {stripeAccount:account,idempotencyKey:`${key}:abandon`});}catch{/* Reconciliation retains the attempt and its fee. */}
    throw retry();
   }
  }
  // Adopted sessions already have their original financial records.
  if(managed){
   const allocation=await persistPaymentAllocation(db,{businessId:b.business_id,paymentKey:key,sourceReference:`booking:${b.id}`,allocation:combinedEligibleAllocation("payment_link",amount,"USD")});
   await associatePaymentAllocationCheckout(db,{allocationId:allocation?.id??null,businessId:b.business_id,checkoutSessionId:session.id});
  }
  const finish=await db.rpc("finish_rental_deposit_attempt",{...args,p_attempt:a.id,p_session:session.id,p_deadline:options.deadline?.toISOString()??null,p_never:options.deadline===null,p_update_deadline:!options.authorized});
  if(finish.error||!finish.data){
   await revokeRentalDepositSessions(db,stripe,{businessId:b.business_id,bookingId:b.id}).catch(()=>undefined);
   throw retry();
  }
  if(session.status==="expired")continue;
  if(session.payment_status==="paid"||session.status==="complete")throw paid();
  if(!session.url)throw retry();
  // A customer may have joined a staff-created attempt while it was being prepared.
  if(options.authorized&&session.metadata?.final_payment_authorized!=="true")continue;
  return session;
 }
 throw retry();
}
