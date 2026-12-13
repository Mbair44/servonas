import type Stripe from "stripe";
import {verifyMixedStripeSession,type MixedPaymentState} from "./mixedCheckoutPaymentRecovery.ts";

const providerId=(value:string|{id:string}|null|undefined)=>typeof value==="string"?value:value?.id??null;

export function classifyMixedCheckoutSession(attempt:MixedPaymentState,account:string,session:Stripe.Checkout.Session){
 const outcome=verifyMixedStripeSession(attempt,account,session);
 const intent=typeof session.payment_intent==="object"?session.payment_intent:null;
 if(outcome==="terminal_review"&&(session.payment_intent===null||intent?.status==="canceled")){
  return {kind:"expired" as const};
 }
 if(outcome!=="paid_review")return {kind:"pending" as const};
 const charge=typeof intent?.latest_charge==="object"?intent.latest_charge:null;
 const fee=typeof charge?.application_fee==="object"?charge.application_fee:null;
 const amount=attempt.accepted_quote.depositCents;
 const feeAmount=attempt.session_parameters?.payment_intent_data?.application_fee_amount??0;
 if(session.mode!=="payment"||session.status!=="complete"||intent?.status!=="succeeded"||
   intent.amount_received!==amount||intent.currency?.toUpperCase()!==attempt.accepted_quote.currency||
   !charge?.id||providerId(charge.payment_intent)!==intent.id||charge.amount_captured!==amount||
   charge.currency.toUpperCase()!==attempt.accepted_quote.currency||!charge.captured||!charge.paid||
   (feeAmount>0?fee?.amount!==feeAmount||!fee?.id||providerId(fee.charge)!==charge.id||fee.account!==account:
    Boolean(charge.application_fee)||(charge.application_fee_amount??0)!==0)){
  throw Error("Stripe payment or application fee does not match the accepted attempt.");
 }
 return {kind:"paid" as const,evidence:{
  account,session:session.id,intent:intent.id,charge:charge.id,amount,currency:attempt.accepted_quote.currency,
  feeAmount,feeId:fee?.id??null,refundDetected:charge.amount_refunded>0,
 }};
}

export function verifyMixedFullRefund(input:{paymentIntentId:string;chargeId:string;amountCents:number;currency:string},
 charge:Stripe.Charge,refunds:Stripe.Refund[],hasMore:boolean){
 if(hasMore||providerId(charge.payment_intent)!==input.paymentIntentId||charge.id!==input.chargeId||
   charge.amount_captured!==input.amountCents||charge.amount_refunded!==input.amountCents||
   !charge.refunded||charge.currency.toUpperCase()!==input.currency)throw Error("Stripe has not verified a full refund.");
 const verified=refunds.filter(refund=>refund.status==="succeeded");
 if(verified.some(refund=>providerId(refund.charge)!==charge.id||providerId(refund.payment_intent)!==input.paymentIntentId||
    refund.currency.toUpperCase()!==input.currency||!Number.isSafeInteger(refund.amount)||refund.amount<=0)||
    new Set(verified.map(refund=>refund.id)).size!==verified.length||
    verified.reduce((total,refund)=>total+refund.amount,0)!==input.amountCents)throw Error("Stripe refund records do not reconcile.");
 return verified.map(refund=>({id:refund.id,amount:refund.amount}));
}
