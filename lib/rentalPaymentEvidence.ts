export type RentalPaymentEvidence={
 businessId:string;bookingId:string;customerId:string|null;jobId:string|null;accountId:string;
 intentId:string;sessionId:string;chargeId:string;amount:number;currency:string;method:string;
 processingFee:number|null;platformFee:number|null;net:number|null;
};
export type RecordedRentalPayment={
 business_id:string;booking_id:string;customer_id:string|null;job_id:string|null;invoice_id:string|null;
 provider_account_id:string|null;provider_payment_intent_id:string|null;provider_checkout_session_id:string|null;
 provider_charge_id:string|null;amount_cents:number;status:string;currency:string;payment_purpose:string|null;
 idempotency_key:string|null;payment_method_type:string|null;processing_fee_cents:number|null;platform_fee_cents:number|null;net_amount_cents:number|null;
};
// A replay must agree with both the provider evidence and the immutable ledger.
// Never substitute stored fees for conflicting provider evidence.
export function rentalReplayConflict(p:RecordedRentalPayment,e:RentalPaymentEvidence):"identity"|"amount"|"fees"|null{
 if(p.business_id!==e.businessId||p.booking_id!==e.bookingId||p.customer_id!==e.customerId||p.job_id!==e.jobId||
   p.invoice_id!==null||p.provider_account_id!==e.accountId||p.provider_payment_intent_id!==e.intentId||
   p.provider_checkout_session_id!==e.sessionId||p.provider_charge_id!==e.chargeId||p.status!=="succeeded"||
   p.currency?.toUpperCase()!==e.currency.toUpperCase()||p.payment_purpose!=="deposit"||
   p.idempotency_key!==`rental:${e.accountId}:${e.intentId}`||p.payment_method_type!==e.method)return "identity";
 if(Number(p.amount_cents)!==e.amount)return "amount";
 if(p.processing_fee_cents!==e.processingFee||p.platform_fee_cents!==e.platformFee||p.net_amount_cents!==e.net)return "fees";
 return null;
}
export function validRentalProviderAmounts(input:{amount:number;intentAmount:number;chargeAmount:number;balanceAmount:number;
 balanceNet:number;processingFee:number;platformFee:number;currency:string;intentCurrency:string;chargeCurrency:string;balanceCurrency:string;
 chargePaid:boolean;chargeSourceMatches:boolean}){
 const x=input;
 return [x.amount,x.intentAmount,x.chargeAmount,x.balanceAmount,x.balanceNet,x.processingFee,x.platformFee].every(n=>Number.isSafeInteger(n)&&n>=0)&&
  x.amount>0&&x.amount===x.intentAmount&&x.amount===x.chargeAmount&&x.amount===x.balanceAmount&&
  x.currency.toLowerCase()==="usd"&&[x.intentCurrency,x.chargeCurrency,x.balanceCurrency].every(c=>c.toLowerCase()===x.currency.toLowerCase())&&
  x.chargePaid&&x.chargeSourceMatches&&x.balanceNet===x.amount-x.processingFee-x.platformFee;
}

// Stripe balance-transaction fee includes its fee details. Separate the
// application fee once, and reject ambiguous or inconsistent breakdowns.
export function rentalStripeFeeBreakdown(input:{amount:number;fee:number;net:number;applicationFee:number;currency:string;
 details:readonly {amount:number;currency:string;type:string}[]|null}){
 const {amount,fee,net,applicationFee,currency,details}=input;
 if(![amount,fee,net,applicationFee].every(n=>Number.isSafeInteger(n)&&n>=0)||net!==amount-fee||applicationFee>fee)return null;
 if(!details){
  return applicationFee===0?{processing:fee,platform:0,net}:null;
 }
 if(details.some(d=>!Number.isSafeInteger(d.amount)||d.amount<0||d.currency.toLowerCase()!==currency.toLowerCase()))return null;
 const total=details.reduce((sum,d)=>sum+d.amount,0);
 const platform=details.filter(d=>d.type==="application_fee").reduce((sum,d)=>sum+d.amount,0);
 if(total!==fee||platform!==applicationFee)return null;
 return {processing:fee-platform,platform,net};
}

export function validRentalGross(input:{amount:number;intentAmount:number;chargeAmount:number;currency:string;
 intentCurrency:string;chargeCurrency:string;chargePaid:boolean;chargeIntentMatches:boolean;refundedAmount:number;refunded:boolean}){
 const x=input;
 return Number.isSafeInteger(x.amount)&&x.amount>0&&x.amount===x.intentAmount&&x.amount===x.chargeAmount&&
  x.currency.toLowerCase()==="usd"&&[x.intentCurrency,x.chargeCurrency].every(c=>c.toLowerCase()==="usd")&&
  x.chargePaid&&x.chargeIntentMatches&&x.refundedAmount===0&&!x.refunded;
}
