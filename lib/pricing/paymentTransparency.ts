import {platformFeeCents,PLATFORM_FEE_MONTHLY_CAP_CENTS} from "./catalog";
import type Stripe from "stripe";

export const money=(cents:number,currency="USD")=>new Intl.NumberFormat("en-US",{style:"currency",currency}).format(cents/10**(new Intl.NumberFormat("en-US",{style:"currency",currency}).resolvedOptions().maximumFractionDigits??2));
/** The processing amount is an explicit hypothetical input, never a Stripe rate. */
export function paymentExample(gross:number,processing:number,remaining:number){
 if(![gross,processing,remaining].every(Number.isSafeInteger)||gross<0||processing<0||processing>gross||remaining<0||remaining>PLATFORM_FEE_MONTHLY_CAP_CENTS)throw new Error("Invalid example amounts.");
 const platform=platformFeeCents(gross,remaining);
 if(processing+platform>gross)throw new Error("Example fees exceed payment.");
 return {gross,processing,platform,net:gross-processing-platform};
}
export function feeCapProgress(captured:number,reserved:number,cap=PLATFORM_FEE_MONTHLY_CAP_CENTS){
 if(![captured,reserved,cap].every(Number.isSafeInteger)||captured<0||reserved<0||cap<0)throw new Error("Invalid fee cycle.");
 return {captured,reserved,cap,remaining:Math.max(0,cap-captured-reserved),reached:captured>=cap};
}
export function chargeTransparency(charge:Stripe.Charge){
 const balance=typeof charge.balance_transaction==="object"&&charge.balance_transaction?charge.balance_transaction:null;
 const applicationFee=typeof charge.application_fee==="object"&&charge.application_fee?charge.application_fee:null;
 const stripeDetails=balance?.fee_details?.filter(d=>d.type==="stripe_fee");
 return {
  gross:charge.amount,currency:charge.currency.toUpperCase(),
  platform:applicationFee?.amount??(charge.application_fee_amount===null||charge.application_fee_amount===0?0:null),
  platformCurrency:applicationFee?.currency.toUpperCase()??charge.currency.toUpperCase(),
  platformRefunded:applicationFee?.amount_refunded??(charge.application_fee_amount===null||charge.application_fee_amount===0?0:null),refunded:charge.amount_refunded,
  processing:stripeDetails?.length?stripeDetails.reduce((sum,d)=>sum+d.amount,0):null,
  balanceNet:balance?.net??null,balanceCurrency:balance?.currency.toUpperCase()??null,
  balanceStatus:balance?.status??null,paymentStatus:charge.status,
 };
}

/** Stripe v1 direct-charge fee payer values. Unknown configurations stay unknown. */
export function directChargeFeePayer(account:Pick<Stripe.Account,"controller">){
 const payer=account.controller?.fees?.payer;
 if(payer==="account"||payer==="application_express"||payer==="application_custom")return "connected account" as const;
 if(payer==="application")return "Servonas platform" as const;
 return null;
}
