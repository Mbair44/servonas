import {fingerprintFinancialState,canonicalJson} from "@/lib/financial/amendmentQuote";

const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const rows=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.map(object):[];
const sorted=(values:Record<string,unknown>[],key:(value:Record<string,unknown>)=>string)=>
 [...values].sort((a,b)=>key(a).localeCompare(key(b))||canonicalJson(a).localeCompare(canonicalJson(b)));

function taxBreakdown(value:unknown){
 return sorted(rows(value).map(entry=>{
  const jurisdiction=object(entry.jurisdiction),rate=object(entry.tax_rate_details);
  return {amount:entry.amount??null,taxableAmount:entry.taxable_amount??null,
   taxabilityReason:entry.taxability_reason??null,
   jurisdiction:typeof entry.jurisdiction==="string"?entry.jurisdiction:{country:jurisdiction.country??null,state:jurisdiction.state??null,county:jurisdiction.county??null,city:jurisdiction.city??null,level:jurisdiction.level??null,displayName:jurisdiction.display_name??null},
   rate:{percentageDecimal:rate.percentage_decimal??null,taxType:rate.tax_type??null,rateType:rate.rate_type??null,flatAmount:rate.flat_amount??null}};
 }),entry=>canonicalJson(entry));
}

/** Compare committable terms, while retaining the current Stripe calculation
 * and its raw provider response separately in the persisted tax snapshot. */
export function setupProposalFingerprint(input:{businessId:string;bookingId:string;base:string;proposedSetup:unknown;originalFinancial:unknown;proposedFinancial:unknown;proposedTaxSnapshot:unknown}){
 const setup=object(input.proposedSetup),tax=object(input.proposedTaxSnapshot);
 const allocations=sorted(rows(setup.invoiceLineAllocations).map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>key!=="id"&&key!=="taxProviderMetadata"))),row=>String(row.productId??""));
 const selected=sorted(rows(setup.selectedProducts),row=>String(row.inventoryItemId??""));
 const taxLines=sorted(rows(tax.lines).map(line=>({
  id:line.id??null,amountCents:line.amountCents??null,discountCents:line.discountCents??null,
  taxCents:line.taxCents??null,taxableBasisCents:line.taxableBasisCents??null,
  taxable:line.taxable??null,taxCode:line.taxCode??null,discountEligible:line.discountEligible??null,
  taxabilityReason:object(line.providerDetails).taxability_reason??null,
  taxBreakdown:taxBreakdown(object(line.providerDetails).tax_breakdown),
 })),line=>String(line.id??""));
 const lifecycle=object(tax.taxLifecycleAmendment);
 const lifecycleTerms=Object.keys(lifecycle).length?{
  version:lifecycle.version??null,recognition:lifecycle.recognition??null,startAt:lifecycle.startAt??null,
  businessId:lifecycle.businessId??null,activationId:lifecycle.activationId??null,
  connectedAccountId:lifecycle.connectedAccountId??null,displayMode:lifecycle.displayMode??null,
  taxCents:lifecycle.taxCents??null,
  lines:sorted(rows(lifecycle.lines),line=>String(line.reference??"")),
 }:null;
 return fingerprintFinancialState({businessId:input.businessId,bookingId:input.bookingId,base:input.base,
  setup:{...setup,selectedProducts:selected,invoiceLineAllocations:allocations},
  originalFinancial:input.originalFinancial,proposedFinancial:input.proposedFinancial,
  tax:{settings:tax.settings??null,customerExempt:tax.customerExempt??null,
   lines:taxLines,taxLifecycleAmendment:lifecycleTerms}});
}
