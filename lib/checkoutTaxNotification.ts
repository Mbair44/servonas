import {createBusinessNotification} from "./businessNotifications";
import {createHash} from "node:crypto";

type Warning={reference:string;taxCode:string;reason:string};
type Input={businessId:string;businessSlug:string;kind:"failure"|"exemption";error?:unknown;warnings?:Warning[]};

/** Uses the existing tenant inbox and reports storage failures to the caller. */
export async function notifyCheckoutTaxReview(input:Input,create:typeof createBusinessNotification=createBusinessNotification){
 const hour=new Date().toISOString().slice(0,13);
 try{
  const signature=input.warnings?.length?createHash("sha256").update(JSON.stringify([...input.warnings].sort((a,b)=>a.reference.localeCompare(b.reference)))).digest("hex").slice(0,24):null;
  const saved=await create({
   businessId:input.businessId,type:input.kind==="failure"?"checkout_tax_failure":"checkout_tax_exemption_review",
   category:"system",priority:input.kind==="failure"?"urgent":"important",
   title:input.kind==="failure"?"Customer checkout could not verify sales tax":"Review Stripe Tax exemptions",
   body:input.kind==="failure"?"A customer checkout stopped before booking or payment because automatic tax could not be verified. Review the tax configuration.":"Stripe returned an exemption for a component marked taxable. Review whether the exemption is appropriate for the selected charges.",
   actionLabel:"Review tax settings",actionUrl:`/app/${encodeURIComponent(input.businessSlug)}/settings?section=sales-tax`,
   dedupeKey:`checkout-tax-${input.kind}:${input.businessId}:${hour}${signature?`:${signature}`:""}`,
   metadata:{operation:"automatic_booking_tax",...(input.warnings?{warnings:input.warnings.map(w=>({reference:w.reference,taxCode:w.taxCode,reason:w.reason}))}:{})},
  });
  return {status:saved?"saved" as const:"duplicate" as const};
 }catch{
  console.error("Checkout tax notification could not be saved",{businessId:input.businessId,kind:input.kind});
  return {status:"failed" as const};
 }
}
