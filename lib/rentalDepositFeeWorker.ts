import type Stripe from "stripe";
import {rentalStripeFeeBreakdown,validRentalGross} from "./rentalPaymentEvidence";

// Retry using fresh provider evidence in the original connected account.
export async function reconcileRentalDepositFees(db:any,stripe:Stripe){
 const {data,error}=await db.from("payments").select("id,business_id,booking_id,job_id,provider_account_id,provider_payment_intent_id,provider_charge_id,amount_cents,currency")
  .eq("provider","stripe").eq("payment_purpose","deposit").eq("fee_reconciliation_status","pending")
  .order("updated_at",{ascending:true}).limit(25);
 if(error)throw Error("Pending deposit fee queue unavailable");
 let reconciled=0,unresolved=0;
 for(const p of data??[]){
  try{
   if(!p.provider_account_id||!p.provider_payment_intent_id||!p.provider_charge_id)throw Error("Missing identity");
   const intent=await stripe.paymentIntents.retrieve(p.provider_payment_intent_id,
    {expand:["latest_charge.balance_transaction"]},{stripeAccount:p.provider_account_id});
   const charge=typeof intent.latest_charge==="object"?intent.latest_charge:null;
   const balance=charge&&typeof charge.balance_transaction==="object"?charge.balance_transaction:null;
   const chargeIntent=typeof charge?.payment_intent==="string"?charge.payment_intent:charge?.payment_intent?.id;
   const source=balance&&(typeof balance.source==="string"?balance.source:balance.source?.id);
   if(!charge||!balance||intent.id!==p.provider_payment_intent_id||charge.id!==p.provider_charge_id||
    intent.status!=="succeeded"||!intent.livemode||source!==charge.id||balance.amount!==p.amount_cents||
    balance.currency.toUpperCase()!==p.currency||
    !validRentalGross({amount:p.amount_cents,intentAmount:intent.amount_received,chargeAmount:charge.amount_captured,
     currency:p.currency,intentCurrency:intent.currency,chargeCurrency:charge.currency,
     chargePaid:charge.paid&&charge.status==="succeeded",chargeIntentMatches:chargeIntent===intent.id,
     refundedAmount:charge.amount_refunded,refunded:charge.refunded}))throw Error("Evidence mismatch");
   const fees=rentalStripeFeeBreakdown({amount:balance.amount,fee:balance.fee,net:balance.net,
    applicationFee:charge.application_fee_amount??0,currency:balance.currency,details:balance.fee_details});
   if(!fees)throw Error("Fee evidence pending");
   const result=await db.rpc("reconcile_rental_deposit_fees",{p_business:p.business_id,p_payment:p.id,
    p_account:p.provider_account_id,p_intent:intent.id,p_charge:charge.id,p_amount:p.amount_cents,
    p_processing:fees.processing,p_platform:fees.platform,p_net:fees.net});
   if(result.error)throw Error("Fee reconciliation conflict");
   if(result.data){
    reconciled++;
    // Resolve the incident only when operational fulfillment is also complete.
    const booking=await db.from("bookings").select("status,job_id,amount_paid_cents,deposit_cents")
      .eq("business_id",p.business_id).eq("id",p.booking_id).maybeSingle();
    if(!booking.error&&booking.data&&["confirmed","paid","completed"].includes(booking.data.status)&&
       booking.data.job_id&&Number(booking.data.amount_paid_cents)>=Number(booking.data.deposit_cents)){
     const job=await db.from("jobs").select("id,payment_status").eq("business_id",p.business_id)
       .eq("id",booking.data.job_id).maybeSingle();
     if(!job.error&&job.data&&["partially_paid","paid"].includes(job.data.payment_status))
      await db.from("business_notifications").update({status:"resolved",resolved_at:new Date().toISOString(),updated_at:new Date().toISOString()})
       .eq("business_id",p.business_id).eq("dedupe_key",`paid-booking-job-failure:${p.booking_id}`);
    }
   }
  }catch{unresolved++;}
 }
 return {reconciled,unresolved};
}
