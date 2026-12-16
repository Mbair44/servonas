import { stripeClient, stripePaymentsReady } from "../stripeConnect.ts";
import type { BusinessTaxSettings, InvoiceTaxCustomer, InvoiceTaxSnapshot, TaxProviderName } from "./tax.ts";
import type { InvoiceTaxAddress } from "./invoiceTaxAddress.ts";
import { calculateInvoiceDocumentWithTax } from "./tax.ts";
import type { Discount } from "./calculations.ts";
import {assertStripeZeroTaxReason} from "../stripeTaxability.ts";
import {resolveStripeTaxClassification} from "../stripeTaxCodes.ts";

export type AutomaticTaxReadinessStatus =
  | "unavailable_no_stripe"
  | "setup_required"
  | "ready"
  | "provider_error";

export type AutomaticTaxReadiness = {
  status: AutomaticTaxReadinessStatus;
  available: boolean;
  message: string;
};

type PaymentAccountForTax = {
  provider_account_id?: string | null;
  onboarding_status?: string | null;
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
  capabilities?: Record<string, string> | null;
  last_provider_error?: string | null;
};

export function stripeAutomaticTaxReadiness(account: PaymentAccountForTax | null | undefined): AutomaticTaxReadiness {
  if (!account?.provider_account_id) {
    return { status: "unavailable_no_stripe", available: false, message: "Connect Stripe to use automatic sales tax." };
  }
  if (account.last_provider_error) {
    return { status: "provider_error", available: false, message: "Stripe Tax is temporarily unavailable. Refresh Stripe status or try again." };
  }
  const cardPaymentsCapability = account.capabilities?.card_payments ?? null;
  const transfersCapability = account.capabilities?.transfers ?? null;
  const readyForPayments = stripePaymentsReady(account);
  const capabilityReady = (!cardPaymentsCapability || cardPaymentsCapability === "active")
    && (!transfersCapability || transfersCapability === "active");
  if (readyForPayments && capabilityReady) {
    return { status: "ready", available: true, message: "Automatic sales tax is ready." };
  }
  return { status: "setup_required", available: false, message: "Stripe Tax setup required." };
}

export class InvoiceAutomaticTaxError extends Error {
  code: "provider_unavailable" | "provider_request_failed" | "address_invalid";
  retryable: boolean;

  constructor(code: InvoiceAutomaticTaxError["code"], message: string, retryable = false) {
    super(message);
    this.name = "InvoiceAutomaticTaxError";
    this.code = code;
    this.retryable = retryable;
  }
}

export type StripeTaxLineResult = {
  taxCents: number;
  taxRateBasisPoints: number;
  taxProviderMetadata: Record<string, unknown>;
  externalTaxCalculationId: string | null;
};

/** Reject incomplete provider responses instead of recording missing line tax as $0. */
export function assertCompleteStripeTaxLineResults(input:{
  references:string[];
  results:Map<string,StripeTaxLineResult>;
  expectedTaxCents:number;
}){
  if(!Number.isSafeInteger(input.expectedTaxCents)||input.expectedTaxCents<0
    ||new Set(input.references).size!==input.references.length
    ||input.results.size!==input.references.length
    ||input.references.some(reference=>!input.results.has(reference))
    ||[...input.results.keys()].some(reference=>!input.references.includes(reference))
    ||[...input.results.values()].some(line=>!Number.isSafeInteger(line.taxCents)||line.taxCents<0)
    ||[...input.results.values()].reduce((sum,line)=>sum+line.taxCents,0)!==input.expectedTaxCents){
    throw new InvoiceAutomaticTaxError("provider_request_failed","Stripe returned incomplete tax line results. Please retry this invoice.",true);
  }
  for(const result of input.results.values()){
    const breakdown=Array.isArray(result.taxProviderMetadata.tax_breakdown)?result.taxProviderMetadata.tax_breakdown as Array<{taxability_reason?:unknown}>:[];
    try{
      assertStripeZeroTaxReason({taxCents:result.taxCents,reasons:breakdown.map(entry=>entry?.taxability_reason),context:"invoice"});
    }catch{
      throw new InvoiceAutomaticTaxError("provider_request_failed","Stripe returned zero invoice tax without a supported non-taxable or exemption reason. Please review tax setup before retrying.",true);
    }
  }
}

export async function calculateStripeTaxForInvoice(input: {
  stripeAccountId: string;
  address: InvoiceTaxAddress;
  customer: InvoiceTaxCustomer | null;
  settings: BusinessTaxSettings;
  currency: string;
  lines: Array<{
    id?: string;
    name: string;
    quantity: string;
    unitPriceCents: number;
    taxable: boolean;
    taxCode?: string | null;
    taxCodeScope?:"rental"|"addon"|"service";
    discount?: Discount;
  }>;
  feesCents?: number[];
  documentDiscount?: Discount;
  deposit?: Discount;
  amountPaidCents?: number;
  amountRefundedCents?: number;
  businessDefaultTaxCode?:string|null;
  businessDefaultAddonTaxCode?:string|null;
  businessDefaultServiceTaxCode?:string|null;
}, getClient:typeof stripeClient=stripeClient): Promise<{
  totals: ReturnType<typeof calculateInvoiceDocumentWithTax>;
  lineResults: StripeTaxLineResult[];
  taxSnapshot: InvoiceTaxSnapshot;
}> {
  const classifiedLines=input.lines.map(line=>{const scope=line.taxCodeScope??"rental";const classification=resolveStripeTaxClassification({component:line.name,taxable:line.taxable,defaultTaxable:input.settings.defaultInvoiceItemTaxable,serviceTaxCode:scope==="service"?line.taxCode:null,itemTaxCode:scope!=="service"?line.taxCode:null,addonDefaultTaxCode:scope==="addon"?input.businessDefaultAddonTaxCode:null,serviceDefaultTaxCode:scope==="service"?input.businessDefaultServiceTaxCode:null,businessDefaultTaxCode:scope==="rental"?input.businessDefaultTaxCode:null,automaticTax:input.settings.taxEnabled&&input.settings.calculationMethod==="automatic"&&!input.customer?.taxExempt,requireServiceCode:scope==="service"});return {...line,taxable:classification.taxable,taxCode:classification.taxCode};});
  const taxableLines = classifiedLines.filter((line) => line.taxable);
  if (!taxableLines.length) {
    const totals = calculateInvoiceDocumentWithTax({
      currency: input.currency,
      lines: classifiedLines.map((line) => ({
        currency: input.currency,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
        taxable: line.taxable,
        discount: line.discount,
      })),
      documentDiscount: input.documentDiscount,
      feesCents: input.feesCents,
      deposit: input.deposit,
      amountPaidCents: input.amountPaidCents,
      amountRefundedCents: input.amountRefundedCents,
      taxContext: {
        settings: input.settings,
        customer: input.customer,
        provider: "stripe_tax" satisfies TaxProviderName,
        source: "provider",
        effectiveTaxRateBasisPoints: 0,
      },
      providerMetadata: { address_source: input.address.source, no_taxable_lines: true },
      taxSourceAddressSnapshot: input.address.snapshot,
      providerLineResults: classifiedLines.map(() => ({
        taxCents: 0,
        taxRateBasisPoints: 0,
        taxProviderMetadata: {},
        externalTaxCalculationId: null,
      })),
    });
    return {
      totals,
      lineResults: classifiedLines.map(() => ({
        taxCents: 0,
        taxRateBasisPoints: 0,
        taxProviderMetadata: {},
        externalTaxCalculationId: null,
      })),
      taxSnapshot: totals.taxSnapshot,
    };
  }
  const stripe = getClient() as any;
  let calculation: any;
  try {
    calculation = await stripe.tax.calculations.create({
      currency: input.currency.toLowerCase(),
      line_items: taxableLines.map((line, index) => ({
        amount: Math.round(line.unitPriceCents * Math.max(1, Number(line.quantity || "1"))),
        reference: line.id ?? `line_${index + 1}`,
        tax_behavior: input.settings.displayMode,
        tax_code: line.taxCode?.trim() || undefined,
      })),
      customer_details: {
        address: {
          line1: input.address.line1,
          line2: input.address.line2 ?? undefined,
          city: input.address.city,
          state: input.address.state,
          postal_code: input.address.postalCode,
          country: input.address.country,
        },
        address_source: "shipping",
        taxability_override: input.customer?.taxExempt ? "exempt" : "none",
      },
    }, { stripeAccount: input.stripeAccountId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Stripe Tax error";
    throw new InvoiceAutomaticTaxError("provider_request_failed", "Automatic tax couldn't be calculated right now. Please try again or switch this invoice to manual tax.", true);
  }
  if(typeof calculation?.id!=="string"||!calculation.id
    ||!Number.isSafeInteger(calculation.tax_amount_exclusive)||calculation.tax_amount_exclusive<0
    ||!Number.isSafeInteger(calculation.tax_amount_inclusive)||calculation.tax_amount_inclusive<0){
    throw new InvoiceAutomaticTaxError("provider_request_failed","Stripe returned incomplete tax totals. Please retry this invoice.",true);
  }
  const lineItems: any[]=[];
  try{
    for await(const line of stripe.tax.calculations.listLineItems(calculation.id,{limit:100,expand:['data.tax_breakdown']},{stripeAccount:input.stripeAccountId}))lineItems.push(line);
  }catch{
    throw new InvoiceAutomaticTaxError("provider_request_failed","Stripe tax line results could not be retrieved. Please retry this invoice.",true);
  }
  const lineResultMap = new Map<string, StripeTaxLineResult>();
  for (const line of lineItems) {
    const reference = typeof line?.reference === "string" ? line.reference : null;
    if (!reference) continue;
    if(!Number.isSafeInteger(line.amount)||line.amount<0||!Number.isSafeInteger(line.amount_tax)||line.amount_tax<0){
      throw new InvoiceAutomaticTaxError("provider_request_failed","Stripe returned invalid tax line amounts. Please retry this invoice.",true);
    }
    const taxableAmount = line.amount;
    const taxAmount = line.amount_tax;
    const taxBreakdown=Array.isArray(line.tax_breakdown)?line.tax_breakdown:[];
    const effectiveRate = taxableAmount > 0 ? Math.round((taxAmount / taxableAmount) * 10_000) : 0;
    if(lineResultMap.has(reference))throw new InvoiceAutomaticTaxError("provider_request_failed","Stripe returned duplicate tax line references. Please retry this invoice.",true);
    lineResultMap.set(reference, {
      taxCents: Number.isFinite(taxAmount) ? taxAmount : 0,
      taxRateBasisPoints: effectiveRate,
      taxProviderMetadata: {
        taxability_reason: line.taxability_reason ?? null,
        tax_breakdown: taxBreakdown,
      },
      externalTaxCalculationId: calculation?.id ?? null,
    });
  }
  const taxableReferences=taxableLines.map((line,index)=>line.id??`line_${index+1}`);
  assertCompleteStripeTaxLineResults({references:taxableReferences,results:lineResultMap,
    expectedTaxCents:calculation.tax_amount_exclusive+calculation.tax_amount_inclusive});
  const lineResults = classifiedLines.map((line, index) => line.taxable
    ? lineResultMap.get(line.id ?? `line_${index + 1}`)!
    : {
        taxCents: 0,
        taxRateBasisPoints: 0,
        taxProviderMetadata: {},
        externalTaxCalculationId: calculation?.id ?? null,
      });
  const totals = calculateInvoiceDocumentWithTax({
    currency: input.currency,
    lines: classifiedLines.map((line, index) => ({
      currency: input.currency,
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      taxable: line.taxable,
      taxCentsOverride: lineResults[index]?.taxCents ?? 0,
      discount: line.discount,
    })),
    documentDiscount: input.documentDiscount,
    feesCents: input.feesCents,
    deposit: input.deposit,
    amountPaidCents: input.amountPaidCents,
    amountRefundedCents: input.amountRefundedCents,
    taxContext: {
      settings: input.settings,
      customer: input.customer,
      provider: "stripe_tax" satisfies TaxProviderName,
      source: "provider",
      effectiveTaxRateBasisPoints: Number(calculation?.tax_amount_exclusive ?? 0) > 0 && Number(calculation?.amount_total ?? 0) > 0
        ? Math.round((Number(calculation.tax_amount_exclusive) / Math.max(1, Number(calculation.amount_total) - Number(calculation.tax_amount_exclusive))) * 10_000)
        : 0,
    },
    providerMetadata: {
      tax_provider_calculation_id: calculation?.id ?? null,
      address_source: input.address.source,
      tax_breakdown: Array.isArray(calculation?.tax_breakdown) ? calculation.tax_breakdown : [],
    },
    taxJurisdiction: typeof calculation?.tax_breakdown?.[0]?.jurisdiction === "string" ? calculation.tax_breakdown[0].jurisdiction : null,
    externalTaxCalculationId: calculation?.id ?? null,
    taxSourceAddressSnapshot: input.address.snapshot,
    providerLineResults: lineResults,
  });
  return { totals, lineResults, taxSnapshot: totals.taxSnapshot };
}
