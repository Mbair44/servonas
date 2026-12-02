import { calculateBookingTax, type BookingTaxProvider } from "./bookingTax.ts";
import { calculateDiscount, type DiscountRule } from "./discounts.ts";
import type { BusinessTaxSettings } from "./financial/tax.ts";

export type ServiceJobCatalogService={id:string;businessId:string;name:string;priceCents:number;active:boolean;taxable?:boolean;taxCode?:string|null};
export type ServiceJobQuoteLine={serviceId:string;quantity:number;authorizedUnitPriceCents?:number};
const cents=(value:number,label:string)=>{if(!Number.isSafeInteger(value)||value<0||value>2147483647)throw new Error(`Invalid ${label}.`);return value;};

/** Read-only canonical pricing for service jobs. Service jobs currently have no persisted travel-fee or deposit policy, so neither is invented here. */
export async function quoteServiceJob(input:{businessId:string;services:ServiceJobCatalogService[];lines:ServiceJobQuoteLine[];tax:BusinessTaxSettings;discount?:DiscountRule|null;discountEligibleServiceIds?:Set<string>;customerTaxExempt?:boolean;staffPricingOverrideAuthorized?:boolean;automaticTaxProvider?:BookingTaxProvider}){
 if(!input.lines.length)throw new Error("Choose at least one service.");
 const catalog=new Map(input.services.filter(service=>service.businessId===input.businessId&&service.active).map(service=>[service.id,service]));
 const merged=new Map<string,ServiceJobQuoteLine>();
 for(const line of input.lines){const service=catalog.get(line.serviceId);if(!service)throw new Error("A selected service is unavailable.");if(!Number.isSafeInteger(line.quantity)||line.quantity<1)throw new Error(`Invalid quantity for ${service.name}.`);if(line.authorizedUnitPriceCents!==undefined&&!input.staffPricingOverrideAuthorized)throw new Error("A staff pricing override is not authorized.");const prior=merged.get(service.id);if(prior&&prior.authorizedUnitPriceCents!==line.authorizedUnitPriceCents)throw new Error(`Use one unit price for ${service.name}.`);merged.set(service.id,{...line,quantity:(prior?.quantity??0)+line.quantity});}
 const lines=[...merged.values()].map(line=>{const service=catalog.get(line.serviceId)!;const unitPriceCents=cents(line.authorizedUnitPriceCents??service.priceCents,"service price");return{id:service.id,name:service.name,quantity:line.quantity,unitPriceCents,amountCents:unitPriceCents*line.quantity,taxable:service.taxable??input.tax.defaultInvoiceItemTaxable,taxCode:service.taxCode??null};});
 const discountResult=input.discount?calculateDiscount(input.discount,lines.map(line=>({id:line.id,quantity:line.quantity,unitPriceCents:line.unitPriceCents})),input.discountEligibleServiceIds??new Set(lines.map(line=>line.id))):null;if(discountResult&&!discountResult.ok&&discountResult.reason!=="below_minimum")throw new Error(discountResult.error);
 if(input.tax.calculationMethod==="automatic"&&!input.automaticTaxProvider)throw new Error("Automatic tax requires an authoritative tax provider.");
 const tax=await calculateBookingTax({lines,discountCents:discountResult?.ok?discountResult.discountCents:0,delivery:{id:"service_travel",amountCents:0,taxable:false},settings:input.tax,exempt:input.customerTaxExempt===true,depositPercent:0},input.automaticTaxProvider??(async()=>({calculationId:"manual",lines:[]})));
 return{lines,subtotalCents:tax.subtotalCents,discountCents:tax.discountCents,taxCents:tax.taxCents,totalCents:tax.totalCents,depositCents:0,balanceDueCents:tax.totalCents,discount:discountResult?.ok?discountResult.snapshot:null,taxSnapshot:tax.snapshot};
}
