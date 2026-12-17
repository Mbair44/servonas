import type {CheckoutTiming} from './checkoutTiming.ts';
import {stripeClient} from './stripeConnect.ts';
import type {BookingTaxProvider} from './bookingTax.ts';
import {validStripeTaxCode} from './stripeTaxCodes.ts';
import {assertStripeZeroTaxReason} from './stripeTaxability.ts';

/** Temporary CSB diagnostic. Read-only and deliberately independent of checkout success. */
export async function logInactiveBookingTaxSettings(
 businessId:string,
 accountId:string|null|undefined,
 getClient:typeof stripeClient=stripeClient,
){
 if(businessId!=="cb25acc0-3623-4c06-9041-89a88f4ad6ed"||!accountId)return;
 try{
  const settings=await getClient().tax.settings.retrieve({}, {stripeAccount:accountId,timeout:5000,maxNetworkRetries:0});
  console.info("Checkout Stripe Tax settings diagnostic",{
   operation:"automatic_booking_tax_settings_diagnostic",
   businessId,accountId,
   status:settings.status,
   status_details:settings.status_details,
   missingFields:settings.status_details?.pending?.missing_fields??[],
   head_office:settings.head_office,
   defaults:{tax_code:settings.defaults.tax_code},
   livemode:settings.livemode,
  });
 }catch{
  // Never serialize the SDK error: it can contain request data or credentials.
  console.warn("Checkout Stripe Tax settings diagnostic unavailable",{
   operation:"automatic_booking_tax_settings_diagnostic",businessId,accountId,
  });
 }
}

/** Same connected Stripe Tax provider as invoices, with already-discounted amounts. */
export function bookingTaxProvider(accountId:string|null|undefined,address:{line1:string;city:string;state:string;postal_code:string;country:string},displayMode:'exclusive'|'inclusive',getClient:typeof stripeClient=stripeClient,timing?:CheckoutTiming):BookingTaxProvider{
 return async lines=>{
  if(!accountId||!address.line1||!address.city||!address.state||!address.postal_code||!address.country)throw new Error('Automatic tax requires a connected Stripe account and complete delivery address.');
  const stripe=getClient();
  const expected=new Map(lines.map(line=>[line.id,line]));
  if(expected.size!==lines.length||lines.some(line=>!line.taxCode||!validStripeTaxCode(line.taxCode)))throw new Error('Automatic tax requires unique references and explicit classifications.');
  const create=()=>stripe.tax.calculations.create({currency:'usd',line_items:lines.map(line=>({reference:line.id,amount:line.amountCents,tax_behavior:displayMode,tax_code:line.taxCode!})),customer_details:{address,address_source:'shipping'}},{stripeAccount:accountId});
  const calculation=await (timing?timing.measure('stripe_tax_create',create):create());
  if(!calculation.id||!Number.isSafeInteger(calculation.tax_amount_exclusive)||!Number.isSafeInteger(calculation.tax_amount_inclusive)||calculation.tax_amount_exclusive<0||calculation.tax_amount_inclusive<0)throw new Error('Automatic tax calculation is incomplete.');
  const results: Array<{id:string;taxCents:number;metadata:unknown}>=[];
  const seen=new Set<string>();
  const classificationWarnings:Array<{reference:string;taxCode:string;reason:string}>=[];
  const lineStart=performance.now();
  for await(const line of stripe.tax.calculations.listLineItems(calculation.id,{limit:100,expand:['data.tax_breakdown']},{stripeAccount:accountId})){
   const reference=line.reference;
   const requested=reference?expected.get(reference):undefined;
   if(!reference||!requested||seen.has(reference)||line.amount!==requested.amountCents||line.tax_code!==requested.taxCode||!Number.isSafeInteger(line.amount_tax)||line.amount_tax<0)throw new Error('Automatic tax line is incomplete or does not match the request.');
   seen.add(reference);
   const breakdown=Array.isArray(line.tax_breakdown)?line.tax_breakdown:[];
   const reasons=breakdown.map(entry=>entry?.taxability_reason);
   assertStripeZeroTaxReason({taxCents:line.amount_tax,reasons,context:'booking'});
   if(line.amount_tax===0&&requested.taxable){
    for(const reason of new Set(reasons)){
     if(reason==='product_exempt'||reason==='not_subject_to_tax'||reason==='product_exempt_holiday')classificationWarnings.push({reference,taxCode:requested.taxCode!,reason});
    }
   }
   results.push({id:reference,taxCents:line.amount_tax,metadata:line});
  }
  timing?.duration('stripe_tax_lines',performance.now()-lineStart);
  const tax=results.reduce((sum,line)=>sum+line.taxCents,0);
  if(seen.size!==expected.size||tax!==calculation.tax_amount_exclusive+calculation.tax_amount_inclusive||calculation.amount_total!==lines.reduce((sum,line)=>sum+line.amountCents,0)+calculation.tax_amount_exclusive)throw new Error('Automatic tax totals did not reconcile.');
  return {calculationId:calculation.id,lines:results,metadata:{connectedAccountId:accountId,tax_breakdown:calculation.tax_breakdown,expires_at:calculation.expires_at,address,classificationWarnings}};
 };
}
