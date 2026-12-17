import {validateEligiblePaymentAllocation} from "./pricing/paymentAllocation.ts";
import {calculateBookingTax,type BookingTaxLine,type BookingTaxProvider} from "./bookingTax.ts";
import {allocateBundleRevenue} from "./rentalBundleResolver.ts";
import type {BusinessTaxSettings} from "./financial/tax.ts";

export type MixedTaxEquipment={inventoryItemId:string;quantity:number;listUnitPriceCents:number;taxable:boolean;taxCode?:string|null};

export function mixedPackageTaxLines(id:string,priceCents:number,components:MixedTaxEquipment[],discountEligible:boolean):BookingTaxLine[]{
 return allocateBundleRevenue(components,priceCents).map(line=>{
  const item=components.find(part=>part.inventoryItemId===line.inventoryItemId)!;
  return {id:`package:${id}:${line.inventoryItemId}`,amountCents:line.lineTotalCents,taxable:item.taxable,taxCode:item.taxCode,discountEligible};
 });
}

export async function calculateMixedCheckoutFinance(input:{
 lines:BookingTaxLine[];delivery:BookingTaxLine;discountCents:number;discountIncludesDelivery:boolean;
 settings:BusinessTaxSettings;exempt:boolean;depositPercent:number;
 depositExcludedLineIds?:Set<string>;
},provider:BookingTaxProvider){
 const amounts=[...input.lines.map(line=>line.amountCents),input.delivery.amountCents,input.discountCents];
 if(amounts.some(amount=>!Number.isSafeInteger(amount)||amount<0||amount>2147483647)||
  amounts.reduce((sum,amount)=>sum+amount,0)>2147483647||
  new Set([...input.lines,input.delivery].map(line=>line.id)).size!==input.lines.length+1||
  !Number.isFinite(input.depositPercent)||input.depositPercent<0||input.depositPercent>100)
  throw Error("Checkout amounts could not be reconciled.");
 const result=await calculateBookingTax(input,provider);
 if(result.discountCents!==input.discountCents||![result.totalCents,result.taxCents,result.depositCents,result.remainingBalanceCents].every(
  amount=>Number.isSafeInteger(amount)&&amount>=0&&amount<=2147483647)||
  result.depositCents+result.remainingBalanceCents!==result.totalCents)throw Error("Checkout amounts could not be reconciled.");
 return result;
}


export function mixedCheckoutPaymentAllocation(quote:{depositCents:number;taxCents:number;totalCents:number}){
 const {depositCents,taxCents,totalCents}=quote;
 if(depositCents===0)return null;
 if(taxCents>totalCents||depositCents>totalCents)throw Error("Checkout payment exceeds the accepted total.");
 const tax=Number((BigInt(depositCents)*BigInt(taxCents)+BigInt(Math.floor(totalCents/2)))/BigInt(totalCents));
 return validateEligiblePaymentAllocation({version:1,flow:"public_rental_checkout",currency:"USD",
  expectedPaymentCents:depositCents,eligibleChargeCents:depositCents-tax,eligibleTaxCents:tax,
  taxSplitStatus:"available",prohibitedTipsCents:0,prohibitedRefundableSecurityDepositCents:0,prohibitedOverpaymentCents:0});
}
