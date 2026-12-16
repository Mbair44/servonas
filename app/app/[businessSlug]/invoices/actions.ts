"use server";

import { readAcceptedRentalSetup } from "@/lib/rentalSetupService";

import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isMixedBookingJob} from "@/lib/rentalBookingPresentation";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { canManageFinancials } from "@/lib/access";
import {validateRentalPromo,type DiscountSnapshot} from "@/lib/discounts";
import {calculateFinancialDocument} from "@/lib/financial/calculations";
import type { Discount } from "@/lib/financial/calculations";
import { parseCurrencyToCents } from "@/lib/financial/priceBook";
import { calculateInvoiceDocumentWithTax, resolveInvoiceTaxContext, type BusinessTaxSettings } from "@/lib/financial/tax";
import { calculateStripeTaxForInvoice, stripeAutomaticTaxReadiness } from "@/lib/financial/stripeTax";
import { resolveInvoiceTaxAddress, type InvoiceTaxAddressRecord } from "@/lib/financial/invoiceTaxAddress";
import { zonedDateTimeToUtc } from "@/lib/bookingTime";
import { requireWorkspaceCapability } from "@/lib/workspace";
import { generatePublicDocumentToken,publicDocumentTokenHash } from "@/lib/publicDocumentToken";
import { stripeClient,stripeProviderError } from "@/lib/stripeConnect";
import { sendInvoiceFinancialEmail } from "@/lib/communications/invoiceEmailService";
import { sendRentalLifecycleSms } from "@/lib/communications/rentalLifecycleSms";
import type { EstimateFeeDraft, EstimateLineDraft } from "../estimates/actions";

export type InvoiceActionState={error?:string;fieldErrors?:Record<string,string>;values?:Record<string,string>};
const text=(data:FormData,key:string)=>String(data.get(key)??"").trim();
const digitsOnly=(value:string)=>value.replace(/\D/g,"");
const formatPhoneNumber=(value:string)=>{
  const digits=digitsOnly(value).slice(0,10);
  if(digits.length<=3)return digits;
  if(digits.length<=6)return `(${digits.slice(0,3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0,3)}) ${digits.slice(3,6)}-${digits.slice(6)}`;
};
const valuesFrom=(data:FormData)=>Object.fromEntries([...data.entries()].filter(([,value])=>typeof value==="string")) as Record<string,string>;
const safeJson=<T,>(value:string,fallback:T):T=>{try{return JSON.parse(value) as T;}catch{return fallback;}};
const path=(slug:string,id:string,kind:"success"|"error",message:string)=>`/app/${slug}/invoices/${id}?${kind}=${encodeURIComponent(message)}`;

async function nextInvoiceNumberWithFallback(
  supabase: Awaited<ReturnType<typeof requireWorkspaceCapability>>["supabase"],
  businessId: string,
) {
  const { data: rpcNumber, error: rpcError } = await supabase.rpc("next_financial_document_number", {
    p_business_id: businessId,
    p_document_type: "invoice",
  });
  if (rpcNumber && !rpcError) return rpcNumber;

  console.error("Invoice numbering RPC failed; using fallback", {
    businessId,
    code: rpcError?.code,
    message: rpcError?.message,
  });

  const { data: existingInvoices, error: lookupError } = await supabase
    .from("invoices")
    .select("invoice_number")
    .eq("business_id", businessId)
    .like("invoice_number", "INV-%");

  if (lookupError) {
    console.error("Invoice numbering fallback lookup failed", {
      businessId,
      code: lookupError.code,
      message: lookupError.message,
    });
    return null;
  }

  const nextValue =
    (existingInvoices ?? []).reduce((maxValue, row) => {
      const match = /^INV-(\d+)$/.exec(String(row.invoice_number ?? ""));
      if (!match) return maxValue;
      return Math.max(maxValue, Number(match[1]));
    }, 0) + 1;

  return `INV-${String(nextValue).padStart(6, "0")}`;
}

function discount(type:string,raw:string):Discount|null{
  if(type==="none")return {type:"none",value:0};
  if(type==="fixed"){const value=parseCurrencyToCents(raw);return value===null?null:{type:"fixed",value};}
  const value=Number(raw);
  return Number.isFinite(value)&&value>=0&&value<=100?{type:"percentage",value:Math.round(value*100)}:null;
}

type TaxCustomerRow = { id: string; tax_exempt?: boolean | null; tax_exemption_reference?: string | null } | null;
type TaxPaymentAccountRow = {
  provider_account_id?: string | null;
  onboarding_status?: string | null;
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
  disabled_reason?: string | null;
  last_provider_error?: string | null;
  capabilities?: Record<string, string> | null;
} | null;
type TaxLineArtifact = {
  taxRateBasisPoints: number;
  taxProviderMetadata: Record<string, unknown>;
  taxSource: string | null;
  externalTaxCalculationId: string | null;
};

async function resolvePublicInvoiceOrigin(
  context: Awaited<ReturnType<typeof requireWorkspaceCapability>>,
) {
  const fallbackOrigin = (process.env.NEXT_PUBLIC_SITE_URL || (await headers()).get("origin") || "http://localhost:3000").replace(/\/$/, "");
  const { data: website } = await context.supabase
    .from("business_website_settings")
    .select("custom_domain,domain_status")
    .eq("business_id", context.business.id)
    .maybeSingle();
  if (website?.domain_status === "connected" && website.custom_domain) {
    return `https://${String(website.custom_domain).replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  }
  return fallbackOrigin;
}

async function finalizeAndSendInvoice(
  context: Awaited<ReturnType<typeof requireWorkspaceCapability>>,
  invoiceId: string,
): Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }> {
  const { supabase, business, user } = context;
  const {data:invoice}=await supabase.from("invoices").select("id,business_id,customer_id,service_location_id,job_id,title,currency,deposit_type,deposit_value,amount_paid_cents,amount_refunded_cents,document_discount_type,document_discount_value,issue_date,due_date,status,allow_partial_payments,minimum_partial_payment_cents").eq("id",invoiceId).eq("business_id",business.id).eq("is_deleted",false).maybeSingle();
  if(!invoice||invoice.status!=="draft")return { ok:false, error:"Only a complete draft invoice can be sent." };
  const mixed=invoice.job_id&&await isMixedBookingJob(supabase,business.id,invoice.job_id);
  if(mixed){
    const {data:snapshotEvent,error}=await supabase.from("invoice_events").select("id").eq("business_id",business.id)
      .eq("invoice_id",invoiceId).eq("metadata->>source","mixed_booking_snapshot").limit(1).maybeSingle();
    if(error||!snapshotEvent)return {ok:false,error:"This invoice requires review against the accepted rental booking."};
  }else{
    const [{data:lines},{data:fees},{data:customer},{data:billingSettings},{data:paymentAccount},{data:billingAddress}] = await Promise.all([
      supabase.from("invoice_line_items").select("id,name_snapshot,quantity,unit_price_cents,is_taxable,discount_type,discount_value,tax_code_snapshot,service_id,job_addon_id").eq("invoice_id",invoiceId).eq("business_id",business.id).order("sort_order"),
      supabase.from("invoice_fees").select("amount_cents").eq("invoice_id",invoiceId).eq("business_id",business.id).order("sort_order"),
      supabase.from("customers").select("id,tax_exempt,tax_exemption_reference").eq("id",invoice.customer_id).eq("business_id",business.id).eq("is_deleted",false).maybeSingle(),
      supabase.from("business_billing_settings").select("tax_enabled,default_tax_rate_basis_points,tax_calculation_method,tax_display_mode,default_invoice_item_taxable,default_stripe_tax_code,default_addon_stripe_tax_code,default_service_stripe_tax_code").eq("business_id",business.id).maybeSingle(),
      supabase.from("business_payment_accounts").select("provider_account_id,onboarding_status,charges_enabled,payouts_enabled,disabled_reason,last_provider_error,capabilities").eq("business_id",business.id).eq("provider","stripe").maybeSingle(),
      supabase.from("customer_addresses").select("street_address,unit,city,state,postal_code,country").eq("business_id",business.id).eq("customer_id",invoice.customer_id).eq("address_type","billing").eq("is_active",true).order("is_primary",{ascending:false}).limit(1).maybeSingle(),
    ]);
    const {data:invoiceLocation}=invoice.service_location_id
      ? await supabase.from("service_locations").select("street_address,unit,city,state,postal_code,country").eq("id",invoice.service_location_id).eq("business_id",business.id).eq("is_deleted",false).maybeSingle()
      : {data:null};
    const {data:job}=invoice.job_id
      ? await supabase.from("jobs").select("service_location_id").eq("id",invoice.job_id).eq("business_id",business.id).eq("is_deleted",false).maybeSingle()
      : {data:null};
    const {data:jobLocation}=job?.service_location_id
      ? await supabase.from("service_locations").select("street_address,unit,city,state,postal_code,country").eq("id",job.service_location_id).eq("business_id",business.id).eq("is_deleted",false).maybeSingle()
      : {data:null};
    const taxSettings:BusinessTaxSettings={
      taxEnabled:Boolean(billingSettings?.tax_enabled),
      calculationMethod:billingSettings?.tax_calculation_method==="automatic"?"automatic":"manual",
      manualTaxRateBasisPoints:Number(billingSettings?.default_tax_rate_basis_points??0),
      displayMode:billingSettings?.tax_display_mode==="inclusive"?"inclusive":"exclusive",
      defaultInvoiceItemTaxable:Boolean(billingSettings?.default_invoice_item_taxable??true),
    };
    let taxComputation;
    try{
      taxComputation=await calculateInvoiceTotalsForBusiness({
        settings:taxSettings,
        businessDefaultTaxCode:billingSettings?.default_stripe_tax_code??null,
        businessDefaultAddonTaxCode:billingSettings?.default_addon_stripe_tax_code??null,
        businessDefaultServiceTaxCode:billingSettings?.default_service_stripe_tax_code??null,
        customer:customer??null,
        paymentAccount:paymentAccount??null,
        jobServiceLocation:jobLocation as InvoiceTaxAddressRecord|null|undefined,
        invoiceServiceLocation:invoiceLocation as InvoiceTaxAddressRecord|null|undefined,
        customerBillingAddress:billingAddress as InvoiceTaxAddressRecord|null|undefined,
        currency:String(invoice.currency).toUpperCase(),
        lines:(lines??[]).map((line)=>({
          id:line.id,
          name:line.name_snapshot,
          quantity:String(line.quantity),
          unitPriceCents:Number(line.unit_price_cents),
          taxable:Boolean(line.is_taxable),
          taxCode:line.tax_code_snapshot??null,
          taxCodeScope:line.service_id?"service":line.job_addon_id?"addon":"rental",
          discount:{type:line.discount_type as "none"|"fixed"|"percentage",value:Number(line.discount_value)} as Discount,
        })),
        feesCents:(fees??[]).map((fee)=>Number(fee.amount_cents)),
        documentDiscount:{type:String(invoice.document_discount_type) as "none"|"fixed"|"percentage",value:Number(invoice.document_discount_value??0)} as Discount,
        deposit:{type:String(invoice.deposit_type) as "none"|"fixed"|"percentage",value:Number(invoice.deposit_value??0)} as Discount,
        amountPaidCents:Number(invoice.amount_paid_cents??0),
        amountRefundedCents:Number(invoice.amount_refunded_cents??0),
      });
    }catch(error){
      return { ok:false, error:error instanceof Error ? error.message : "Automatic tax could not be finalized." };
    }
    await supabase.from("invoices").update({
      subtotal_cents:taxComputation.totals.subtotalCents,
      discount_total_cents:taxComputation.totals.discountTotalCents,
      tax_total_cents:taxComputation.totals.taxTotalCents,
      fee_total_cents:taxComputation.totals.feeTotalCents,
      grand_total_cents:taxComputation.totals.grandTotalCents,
      deposit_required_cents:taxComputation.totals.depositRequiredCents,
      balance_due_cents:taxComputation.totals.balanceDueCents,
      tax_rate_basis_points:taxComputation.totals.taxSnapshot.taxRateBasisPoints,
      taxable_subtotal_cents:taxComputation.totals.taxSnapshot.taxableSubtotalCents,
      tax_calculation_method:taxComputation.totals.taxSnapshot.taxCalculationMethod,
      tax_display_mode:taxComputation.totals.taxSnapshot.taxDisplayMode,
      tax_provider:taxComputation.totals.taxSnapshot.taxProvider,
      tax_source:taxComputation.totals.taxSnapshot.taxSource,
      tax_jurisdiction:taxComputation.totals.taxSnapshot.taxJurisdiction,
      external_tax_calculation_id:taxComputation.totals.taxSnapshot.externalTaxCalculationId,
      tax_calculated_at:taxComputation.totals.taxSnapshot.taxCalculatedAt,
      tax_customer_exempt:taxComputation.totals.taxSnapshot.taxExemptCustomer,
      tax_exemption_reference_snapshot:taxComputation.totals.taxSnapshot.taxExemptionReference,
      tax_provider_metadata:taxComputation.totals.taxSnapshot.taxProviderMetadata??{},
      tax_source_address_snapshot:taxComputation.totals.taxSnapshot.taxSourceAddressSnapshot??null,
      updated_by:user.id,
    }).eq("id",invoiceId).eq("business_id",business.id).eq("status","draft");
    await Promise.all((lines??[]).map((line,index)=>supabase.from("invoice_line_items").update({
      tax_rate_basis_points:taxComputation.lineArtifacts[index]?.taxRateBasisPoints??0,
      taxable_amount_cents:taxComputation.totals.lines[index]?.taxableAmountCents??0,
      tax_amount_cents:taxComputation.totals.lines[index]?.taxCents??0,
      line_total_cents:taxComputation.totals.lines[index]?.lineTotalCents??0,
      tax_provider_metadata:taxComputation.lineArtifacts[index]?.taxProviderMetadata??{},
      tax_source:taxComputation.lineArtifacts[index]?.taxSource??taxComputation.totals.taxSnapshot.taxSource,
      external_tax_calculation_id:taxComputation.lineArtifacts[index]?.externalTaxCalculationId??taxComputation.totals.taxSnapshot.externalTaxCalculationId,
    }).eq("id",line.id).eq("business_id",business.id)));
  }
  const token=generatePublicDocumentToken(),tokenHash=await publicDocumentTokenHash(token);
  const expiresAt=new Date(Date.now()+365*24*60*60*1000).toISOString();
  const {data,error}=await supabase.from("invoices").update({
    status:"sent",sent_at:new Date().toISOString(),updated_by:user.id,
    public_token_hash:tokenHash,public_token_expires_at:expiresAt,public_token_revoked_at:null,
  })
    .eq("id",invoiceId).eq("business_id",business.id).eq("status","draft").select("id").maybeSingle();
  if(error||!data)return { ok:false, error:"Only a complete draft invoice can be sent." };
  await supabase.from("invoice_events").insert({business_id:business.id,invoice_id:invoiceId,event_type:"sent",actor_user_id:user.id});
  revalidatePath(`/app/${business.slug}/invoices`);
  const origin=await resolvePublicInvoiceOrigin(context);
  await sendInvoiceFinancialEmail(invoiceId,"invoice_sent",{publicUrl:`${origin}/invoice/${token}`});
  return { ok:true, publicUrl:`${origin}/invoice/${token}` };
}

async function ensureInvoiceCustomer(
  context: Awaited<ReturnType<typeof requireWorkspaceCapability>>,
  data: FormData,
) {
  const customerCreateMessage = (code?: string, message?: string | null) => {
    const normalized = (message ?? "").trim();
    if (code === "23502") return "The customer could not be created because a required value is missing.";
    if (code === "22001") return "The customer name is too long. Please shorten it and try again.";
    if (code === "23505") return "A customer with that information already exists. Please choose them from the list instead.";
    if (code === "42501") return "Your workspace is not allowed to create customers from invoices right now.";
    if (normalized) return `The customer could not be created: ${normalized}`;
    return "The customer could not be created. Please review the customer name and try again.";
  };
  const manualCustomerOption = "__manual_customer__";
  const rawCustomerId = text(data, "customerId");
  if (rawCustomerId !== manualCustomerOption) return { customerId: rawCustomerId, valuesCustomerId: rawCustomerId };
  const firstName = text(data, "manualCustomerFirstName");
  const lastName = text(data, "manualCustomerLastName");
  const companyName = text(data, "manualCustomerCompanyName");
  const email = text(data, "manualCustomerEmail").toLowerCase();
  const rawPhone = text(data, "manualCustomerPhone");
  const phoneDigits = digitsOnly(rawPhone);
  const phone = formatPhoneNumber(rawPhone);
  const nameForValidation = [firstName, lastName].filter(Boolean).join(" ") || companyName;
  const fieldErrors: Record<string, string> = {};

  if (!firstName) fieldErrors.manualCustomerFirstName = "First name is required to create the customer.";
  if (!email) fieldErrors.manualCustomerEmail = "Email is required to create the customer.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldErrors.manualCustomerEmail = "Enter a valid email address.";
  if (!phoneDigits) fieldErrors.manualCustomerPhone = "Phone is required to create the customer.";
  else if (phoneDigits.length !== 10) fieldErrors.manualCustomerPhone = "Enter a 10-digit phone number.";

  if (!nameForValidation) {
    fieldErrors.manualCustomerFirstName = fieldErrors.manualCustomerFirstName ?? "Add at least a first name to create the customer.";
  }
  if (nameForValidation.length > 160) {
    return {
      customerId: "",
      valuesCustomerId: rawCustomerId,
      fieldErrors: {
        ...fieldErrors,
        manualCustomerCreate: "The customer name is too long. Please shorten it and try again.",
      },
    };
  }
  if (Object.keys(fieldErrors).length) return { customerId: "", valuesCustomerId: rawCustomerId, fieldErrors };

  const { data: customer, error } = await context.supabase.from("customers").insert({
    business_id: context.business.id,
    first_name: firstName,
    last_name: lastName || "",
    company_name: companyName || null,
    email,
    phone,
    secondary_phone: null,
    preferred_contact_method: "email",
    notes: "Created automatically while drafting an invoice.",
    tax_exempt: false,
    tax_exemption_reference: null,
    tags: [],
    lead_source: "Invoice draft",
    is_active: true,
    created_by: context.user.id,
    updated_by: context.user.id,
  }).select("id").single();
  if (error || !customer) {
    console.error("Invoice inline customer creation failed", { businessId: context.business.id, code: error?.code, message: error?.message });
    return {
      customerId: "",
      valuesCustomerId: rawCustomerId,
      fieldErrors: {
        manualCustomerCreate: customerCreateMessage(error?.code, error?.message),
      },
    };
  }
  return { customerId: customer.id, valuesCustomerId: customer.id };
}

async function calculateInvoiceTotalsForBusiness(input: {
  settings: BusinessTaxSettings;
  customer: TaxCustomerRow;
  paymentAccount?: TaxPaymentAccountRow;
  jobServiceLocation?: InvoiceTaxAddressRecord | null;
  invoiceServiceLocation?: InvoiceTaxAddressRecord | null;
  customerBillingAddress?: InvoiceTaxAddressRecord | null;
  currency: string;
  lines: Array<{ id?: string; name: string; quantity: string; unitPriceCents: number; taxable: boolean; taxCode?: string | null;taxCodeScope?:"rental"|"addon"|"service"; discount?: Discount }>;
  businessDefaultTaxCode?:string|null;
  businessDefaultAddonTaxCode?:string|null;
  businessDefaultServiceTaxCode?:string|null;
  feesCents?: number[];
  documentDiscount?: Discount;
  deposit?: Discount;
  amountPaidCents?: number;
  amountRefundedCents?: number;
}) {
  const customer=input.customer?{
    id:input.customer.id,
    taxExempt:Boolean(input.customer.tax_exempt),
    taxExemptionReference:input.customer.tax_exemption_reference??null,
  }:null;
  const taxContext=resolveInvoiceTaxContext({settings:input.settings,customer});
  if(taxContext.source!=="provider"){
    const totals=calculateInvoiceDocumentWithTax({
      currency:input.currency,
      lines:input.lines.map(line=>({
        currency:input.currency,
        id:line.id,
        quantity:line.quantity,
        unitPriceCents:line.unitPriceCents,
        taxable:line.taxable,
        discount:line.discount,
      })),
      documentDiscount:input.documentDiscount,
      feesCents:input.feesCents,
      deposit:input.deposit,
      amountPaidCents:input.amountPaidCents,
      amountRefundedCents:input.amountRefundedCents,
      taxContext,
    });
    return {
      totals,
      lineArtifacts: input.lines.map(() => ({
        taxRateBasisPoints: taxContext.effectiveTaxRateBasisPoints,
        taxProviderMetadata: {},
        taxSource: totals.taxSnapshot.taxSource,
        externalTaxCalculationId: null,
      } satisfies TaxLineArtifact)),
    };
  }
  const readiness=stripeAutomaticTaxReadiness(input.paymentAccount);
  if(readiness.status!=="ready"||!input.paymentAccount?.provider_account_id){
    throw new Error(readiness.message);
  }
  const address=resolveInvoiceTaxAddress({
    jobServiceLocation:input.jobServiceLocation,
    invoiceServiceLocation:input.invoiceServiceLocation,
    customerBillingAddress:input.customerBillingAddress,
  });
  if(!address.ok){
    throw new Error(address.message);
  }
  const provider=await calculateStripeTaxForInvoice({
    stripeAccountId:input.paymentAccount.provider_account_id,
    address:address.address,
    customer,
    settings:input.settings,
    currency:input.currency,
    lines:input.lines,
    feesCents:input.feesCents,
    documentDiscount:input.documentDiscount,
    deposit:input.deposit,
    amountPaidCents:input.amountPaidCents,
    amountRefundedCents:input.amountRefundedCents,
    businessDefaultTaxCode:input.businessDefaultTaxCode,
    businessDefaultAddonTaxCode:input.businessDefaultAddonTaxCode,
    businessDefaultServiceTaxCode:input.businessDefaultServiceTaxCode,
  });
  return {
    totals: provider.totals,
    lineArtifacts: provider.lineResults.map((line) => ({
      taxRateBasisPoints: line.taxRateBasisPoints,
      taxProviderMetadata: line.taxProviderMetadata,
      taxSource: "provider",
      externalTaxCalculationId: line.externalTaxCalculationId,
    } satisfies TaxLineArtifact)),
  };
}

async function prepare(data:FormData,context:Awaited<ReturnType<typeof requireWorkspaceCapability>>,excludeInvoiceId?:string){
  const values=valuesFrom(data),errors:Record<string,string>={};
  const lines=safeJson<EstimateLineDraft[]>(text(data,"linesJson"),[]);
  const fees=safeJson<EstimateFeeDraft[]>(text(data,"feesJson"),[]);
  const inlineCustomer=await ensureInvoiceCustomer(context,data);
  const customerId=inlineCustomer.customerId,locationId=text(data,"serviceLocationId")||null,jobId=text(data,"jobId")||null;
  const title=text(data,"title");
  values.customerId=inlineCustomer.valuesCustomerId;
  if(text(data,"customerId")==="__manual_customer__"){
    values.manualCustomerFirstName=text(data,"manualCustomerFirstName");
    values.manualCustomerLastName=text(data,"manualCustomerLastName");
    values.manualCustomerCompanyName=text(data,"manualCustomerCompanyName");
    values.manualCustomerEmail=text(data,"manualCustomerEmail");
    values.manualCustomerPhone=text(data,"manualCustomerPhone");
  }
  if(inlineCustomer.fieldErrors)Object.assign(errors,inlineCustomer.fieldErrors);
  if(!customerId&&text(data,"customerId")!=="__manual_customer__")errors.customerId="Choose a customer.";
  if(!title)errors.title="Enter an invoice title.";
  if(!lines.length)errors.lines="Add at least one line item.";
  const [{data:customer},{data:location},{data:job},{data:billingSettings},{data:billingAddress},{data:paymentAccount}]=await Promise.all([
    customerId?context.supabase.from("customers").select("id,tax_exempt,tax_exemption_reference").eq("id",customerId).eq("business_id",context.business.id).eq("is_deleted",false).maybeSingle():Promise.resolve({data:null}),
    locationId?context.supabase.from("service_locations").select("id,customer_id,street_address,unit,city,state,postal_code,country").eq("id",locationId).eq("business_id",context.business.id).eq("is_deleted",false).maybeSingle():Promise.resolve({data:null}),
    jobId?context.supabase.from("jobs").select("id,customer_id,service_location_id").eq("id",jobId).eq("business_id",context.business.id).eq("is_deleted",false).maybeSingle():Promise.resolve({data:null}),
    context.supabase.from("business_billing_settings").select("tax_enabled,default_tax_rate_basis_points,tax_calculation_method,tax_display_mode,default_invoice_item_taxable,default_stripe_tax_code,default_addon_stripe_tax_code,default_service_stripe_tax_code").eq("business_id",context.business.id).maybeSingle(),
    customerId?context.supabase.from("customer_addresses").select("street_address,unit,city,state,postal_code,country").eq("customer_id",customerId).eq("business_id",context.business.id).eq("address_type","billing").eq("is_active",true).order("is_primary",{ascending:false}).limit(1).maybeSingle():Promise.resolve({data:null}),
    context.supabase.from("business_payment_accounts").select("provider_account_id,onboarding_status,charges_enabled,payouts_enabled,disabled_reason,last_provider_error,capabilities").eq("business_id",context.business.id).eq("provider","stripe").maybeSingle(),
  ]);
  const {data:jobLocation}=job?.service_location_id
    ? await context.supabase.from("service_locations").select("street_address,unit,city,state,postal_code,country").eq("id",job.service_location_id).eq("business_id",context.business.id).eq("is_deleted",false).maybeSingle()
    : {data:null};
  if(customerId&&!customer)errors.customerId="Customer does not belong to this business.";
  if(locationId&&(!location||location.customer_id!==customerId))errors.serviceLocationId="Location does not belong to this customer.";
  if(jobId&&(!job||job.customer_id!==customerId))errors.jobId="Job does not belong to this customer.";
  const taxSettings:BusinessTaxSettings={
    taxEnabled:Boolean(billingSettings?.tax_enabled),
    calculationMethod:billingSettings?.tax_calculation_method==="automatic"?"automatic":"manual",
    manualTaxRateBasisPoints:Number(billingSettings?.default_tax_rate_basis_points??0),
    displayMode:billingSettings?.tax_display_mode==="inclusive"?"inclusive":"exclusive",
    defaultInvoiceItemTaxable:Boolean(billingSettings?.default_invoice_item_taxable??true),
  };
  const lineInputs=lines.map((line,index)=>{
    const price=parseCurrencyToCents(line.unitPrice),cost=parseCurrencyToCents(line.internalCost||"0");
    const lineDiscount=discount(line.discountType,line.discountValue||"0");
    if(!line.name.trim()||price===null||cost===null||!lineDiscount)errors.lines=`Correct line ${index+1}.`;
    return {id:line.priceBookItemId||`line_${index+1}`,name:line.name.trim(),currency:"USD",quantity:line.quantity,unitPriceCents:price??-1,taxable:line.taxable,discount:lineDiscount??undefined,taxCode:line.taxCode?.trim()||null,taxCodeScope:line.serviceId?"service" as const:"rental" as const};
  });
  const feeCents=fees.map((fee,index)=>{const amount=parseCurrencyToCents(fee.amount);if(!fee.name.trim()||amount===null)errors.fees=`Correct fee ${index+1}.`;return amount??-1;});
  const rawDocumentDiscountType=text(data,"documentDiscountType");
  const rawDepositType=text(data,"depositType");
  let documentDiscount=discount(rawDocumentDiscountType,text(data,"documentDiscountValue")||"0");
  const deposit=discount(rawDepositType,text(data,"depositValue")||"0");
  if(!documentDiscount)errors.documentDiscountValue="Enter a valid document discount.";
  if(!deposit)errors.depositValue="Enter a valid deposit.";
  let discountSnapshot:DiscountSnapshot|null=null;
  let promoCode=text(data,"promoCode");
  if(!promoCode&&excludeInvoiceId){
    const {data:oldPrice}=await context.supabase.from("invoices").select("subtotal_cents,discount_snapshot").eq("id",excludeInvoiceId).eq("business_id",context.business.id).maybeSingle();
    if(oldPrice?.discount_snapshot&&!Object.keys(errors).length){
      try{const base=calculateFinancialDocument({currency:"USD",lines:lineInputs.map(line=>({...line,taxable:false,discount:undefined}))});if(base.subtotalCents!==Number(oldPrice.subtotal_cents))promoCode=oldPrice.discount_snapshot.code;}catch{errors.lines="Review the invoice line amounts.";}
    }
  }
  if(promoCode&&!Object.keys(errors).length){
    if(lineInputs.some(line=>line.discount&&line.discount.type!=="none"&&line.discount.value>0))errors.documentDiscountValue="Remove line discounts before applying a promotion.";
    else try{
      const undiscounted=calculateFinancialDocument({currency:"USD",lines:lineInputs.map(line=>({...line,taxable:false,discount:undefined}))});
      const promo=await validateRentalPromo(context.supabase,{businessId:context.business.id,code:promoCode,customerId,excludeInvoiceId,items:undiscounted.lines.map((line,index)=>({id:lineInputs[index].id,quantity:1,unitPriceCents:line.lineSubtotalCents}))});
      if(!promo.ok){if("reason" in promo&&promo.reason==="below_minimum")documentDiscount={type:"none",value:0};else errors.documentDiscountValue=promo.error;}
      else{documentDiscount={type:"fixed",value:promo.discountCents};discountSnapshot=promo.snapshot;}
    }catch(error){errors.documentDiscountValue=error instanceof Error?error.message:"The promotion could not be calculated.";}
  }
  let totals;
  let lineArtifacts:TaxLineArtifact[]=[];
  if(!Object.keys(errors).length){
    try{
      const calculation=await calculateInvoiceTotalsForBusiness({
        settings:taxSettings,
        businessDefaultTaxCode:billingSettings?.default_stripe_tax_code??null,
        businessDefaultAddonTaxCode:billingSettings?.default_addon_stripe_tax_code??null,
        businessDefaultServiceTaxCode:billingSettings?.default_service_stripe_tax_code??null,
        customer:customer??null,
        paymentAccount:paymentAccount??null,
        jobServiceLocation:jobLocation as InvoiceTaxAddressRecord|null|undefined,
        invoiceServiceLocation:location as InvoiceTaxAddressRecord|null,
        customerBillingAddress:billingAddress as InvoiceTaxAddressRecord|null,
        currency:"USD",
        lines:lineInputs,
        feesCents:feeCents,
        documentDiscount:documentDiscount!,
        deposit:deposit!,
      });
      totals=calculation.totals;
      lineArtifacts=calculation.lineArtifacts;
    }
    catch(error){errors.lines=error instanceof Error?error.message:"Invoice totals are invalid.";}
  }
  const issueDate=text(data,"issueDate")||null,dueDate=text(data,"dueDate")||null;
  const minimumPartialPayment=parseCurrencyToCents(text(data,"minimumPartialPayment")||"1.00");
  if(minimumPartialPayment===null||minimumPartialPayment<50)errors.minimumPartialPayment="Minimum partial payment must be at least $0.50.";
  if(issueDate&&dueDate&&dueDate<issueDate)errors.dueDate="Due date must be on or after the issue date.";
  if(Object.keys(errors).length||!totals)return {error:"Please correct the highlighted fields.",errors,values};
  return {values,lines,fees,totals,lineArtifacts,payload:{
    customer_id:customerId,service_location_id:locationId,job_id:jobId,title,
    customer_notes:text(data,"customerMessage")||null,internal_notes:text(data,"internalNotes")||null,
    discount_snapshot:discountSnapshot,currency:"USD",subtotal_cents:totals.subtotalCents,discount_total_cents:totals.discountTotalCents,
    tax_total_cents:totals.taxTotalCents,fee_total_cents:totals.feeTotalCents,grand_total_cents:totals.grandTotalCents,
    tax_rate_basis_points:totals.taxSnapshot.taxRateBasisPoints,
    taxable_subtotal_cents:totals.taxSnapshot.taxableSubtotalCents,
    deposit_type:deposit!.type,deposit_value:deposit!.value,deposit_required_cents:totals.depositRequiredCents,
    balance_due_cents:totals.grandTotalCents,document_discount_type:documentDiscount!.type,
    document_discount_value:documentDiscount!.value,issue_date:issueDate,due_date:dueDate,
    tax_calculation_method:totals.taxSnapshot.taxCalculationMethod,
    tax_display_mode:totals.taxSnapshot.taxDisplayMode,
    tax_provider:totals.taxSnapshot.taxProvider,
    tax_source:totals.taxSnapshot.taxSource,
    tax_jurisdiction:totals.taxSnapshot.taxJurisdiction,
    external_tax_calculation_id:totals.taxSnapshot.externalTaxCalculationId,
    tax_calculated_at:totals.taxSnapshot.taxCalculatedAt,
    tax_customer_exempt:totals.taxSnapshot.taxExemptCustomer,
    tax_exemption_reference_snapshot:totals.taxSnapshot.taxExemptionReference,
    tax_provider_metadata:totals.taxSnapshot.taxProviderMetadata??{},
    tax_source_address_snapshot:totals.taxSnapshot.taxSourceAddressSnapshot??null,
    allow_partial_payments:data.get("allowPartialPayments")==="on",
    minimum_partial_payment_cents:minimumPartialPayment!,
  }};
}

async function replaceChildren(context:Awaited<ReturnType<typeof requireWorkspaceCapability>>,invoiceId:string,prepared:Extract<Awaited<ReturnType<typeof prepare>>,{payload:object}>){
  const {supabase,business}=context;
  const [lineDelete,feeDelete]=await Promise.all([
    supabase.from("invoice_line_items").delete().eq("business_id",business.id).eq("invoice_id",invoiceId),
    supabase.from("invoice_fees").delete().eq("business_id",business.id).eq("invoice_id",invoiceId),
  ]);
  if(lineDelete.error||feeDelete.error)return lineDelete.error??feeDelete.error;
  const lineRows=prepared.lines.map((line,index)=>{
    const calculated=prepared.totals.lines[index];
    const taxArtifact=prepared.lineArtifacts?.[index];
    return {
      business_id:business.id,invoice_id:invoiceId,price_book_item_id:line.priceBookItemId||null,
      service_id:line.serviceId||null,name_snapshot:line.name.trim(),description_snapshot:line.description?.trim()||null,
      quantity:line.quantity,unit_type_snapshot:line.unitType,unit_price_cents:parseCurrencyToCents(line.unitPrice)!,
      internal_unit_cost_cents:parseCurrencyToCents(line.internalCost||"0")!,discount_type:line.discountType,
      discount_value:discount(line.discountType,line.discountValue||"0")?.value??0,
      line_discount_cents:calculated.lineDiscountCents+calculated.documentDiscountShareCents,
      is_taxable:line.taxable,tax_rate_basis_points:taxArtifact?.taxRateBasisPoints??prepared.totals.taxSnapshot.taxRateBasisPoints,line_subtotal_cents:calculated.lineSubtotalCents,
      taxable_amount_cents:calculated.taxableAmountCents,tax_amount_cents:calculated.taxCents,line_total_cents:calculated.lineTotalCents,sort_order:index,
      tax_code_snapshot:line.taxCode?.trim()||null,tax_provider_metadata:taxArtifact?.taxProviderMetadata??{},tax_source:taxArtifact?.taxSource??prepared.totals.taxSnapshot.taxSource,external_tax_calculation_id:taxArtifact?.externalTaxCalculationId??prepared.totals.taxSnapshot.externalTaxCalculationId,
    };
  });
  const feeRows=prepared.fees.map((fee,index)=>({business_id:business.id,invoice_id:invoiceId,name_snapshot:fee.name.trim(),amount_cents:parseCurrencyToCents(fee.amount)!,sort_order:index}));
  const [lineInsert,feeInsert]=await Promise.all([
    supabase.from("invoice_line_items").insert(lineRows),
    feeRows.length?supabase.from("invoice_fees").insert(feeRows):Promise.resolve({error:null}),
  ]);
  return lineInsert.error??feeInsert.error;
}

export async function createMixedBookingInvoice(slug:string,jobId:string){
 const context=await requireWorkspaceCapability(slug,"invoices");
 if(!canManageFinancials(context.role))throw Error("You do not have permission to create invoices.");
 const db=getSupabaseAdmin();
 if(!db)throw Error("Invoice service is unavailable.");
 const {data,error}=await db.rpc("create_mixed_booking_invoice",{p_business:context.business.id,p_job:jobId});
 if(error||!data)redirect(`/app/${slug}/invoices/new?jobId=${encodeURIComponent(jobId)}&review=required`);
 redirect(`/app/${slug}/invoices/${data}`);
}

export async function createIndividualSetupInvoice(slug:string,jobId:string){
 const context=await requireWorkspaceCapability(slug,"invoices");
 if(!canManageFinancials(context.role))throw Error("You do not have permission to create invoices.");
 const {supabase,business}=context;
 const [{data:booking},{data:job}]=await Promise.all([
  supabase.from("bookings").select("tax_snapshot").eq("business_id",business.id).eq("job_id",jobId).maybeSingle(),
  supabase.from("jobs").select("id,status").eq("business_id",business.id).eq("id",jobId).eq("is_deleted",false).maybeSingle(),
 ]);
 const review=`/app/${slug}/invoices/new?jobId=${encodeURIComponent(jobId)}&review=required`;
 if(job?.status!=="completed"||!readAcceptedRentalSetup(booking?.tax_snapshot)?.selected)redirect(review);
 const {data,error}=await supabase.rpc("create_completed_job_invoice",{p_job_id:jobId});
 const invoiceId=(Array.isArray(data)?data[0]:data)?.invoice_id;
 if(error||!invoiceId)redirect(review);
 redirect(`/app/${slug}/invoices/${invoiceId}`);
}

export async function createInvoice(slug:string,_state:InvoiceActionState,data:FormData):Promise<InvoiceActionState>{
  const context=await requireWorkspaceCapability(slug,"invoices"),values=valuesFrom(data);
  if(!canManageFinancials(context.role))return {error:"You do not have permission to create invoices.",values};
  const requestKey=text(data,"requestKey");
  const submissionMode=text(data,"submissionMode");
  if(!/^[0-9a-f-]{36}$/i.test(requestKey))return {error:"Refresh the page before submitting.",values};
  const {data:existing}=await context.supabase.from("invoices").select("id").eq("business_id",context.business.id).eq("request_key",requestKey).maybeSingle();
  if(existing)redirect(`/app/${slug}/invoices/${existing.id}`);
  const prepared=await prepare(data,context);
  if(!prepared.payload||!prepared.lines||!prepared.fees||!prepared.totals)return {error:prepared.error,fieldErrors:prepared.errors,values:prepared.values};
  if(prepared.payload.job_id){
    const {data:sourceBooking,error:sourceBookingError}=await context.supabase.from("bookings").select("tax_snapshot")
      .eq("business_id",context.business.id).eq("job_id",prepared.payload.job_id).maybeSingle();
    if(sourceBookingError)return {error:"The linked booking could not be verified.",values};
    if(readAcceptedRentalSetup(sourceBooking?.tax_snapshot)?.selected||await isMixedBookingJob(context.supabase,context.business.id,prepared.payload.job_id))
      return {error:"Open the rental booking invoice preview to use its accepted prices.",values};

    const {data:sourceInvoice}=await context.supabase.from("invoices").select("id")
      .eq("business_id",context.business.id).eq("source_key",prepared.payload.job_id).maybeSingle();
    if(sourceInvoice)redirect(`/app/${slug}/invoices/${sourceInvoice.id}?success=Invoice+already+exists+for+this+job`);
  }
  const invoiceNumber = await nextInvoiceNumberWithFallback(context.supabase, context.business.id);
  if(!invoiceNumber)return {error:"Invoice numbering is unavailable right now. Please try again in a minute.",values};
  let {data:invoice,error}=await context.supabase.from("invoices").insert({
    ...prepared.payload,business_id:context.business.id,invoice_number:invoiceNumber,status:"draft",request_key:requestKey,
    source_key:prepared.payload.job_id,created_by:context.user.id,updated_by:context.user.id,
  }).select("id").single();
  if(error?.code==="23505"){
    const retryInvoiceNumber = await nextInvoiceNumberWithFallback(context.supabase, context.business.id);
    if(retryInvoiceNumber){
      const retryInsert=await context.supabase.from("invoices").insert({
        ...prepared.payload,business_id:context.business.id,invoice_number:retryInvoiceNumber,status:"draft",request_key:requestKey,
        source_key:prepared.payload.job_id,created_by:context.user.id,updated_by:context.user.id,
      }).select("id").single();
      invoice=retryInsert.data;
      error=retryInsert.error;
    }
  }
  if(error||!invoice){console.error("Invoice creation failed",{code:error?.code,message:error?.message,businessId:context.business.id});return {error:error?.code==="23503"?"The selected customer, location, or job is no longer available.":"The invoice could not be created. Your entries are still here.",values};}
  const childError=await replaceChildren(context,invoice.id,prepared);
  if(childError){await context.supabase.from("invoices").update({is_deleted:true}).eq("id",invoice.id);console.error("Invoice lines creation failed",{code:childError.code,invoiceId:invoice.id,businessId:context.business.id});return {error:"The invoice header was created, but its line items could not be saved.",values};}
  await context.supabase.from("invoice_events").insert({business_id:context.business.id,invoice_id:invoice.id,event_type:"created",actor_user_id:context.user.id});
  if(submissionMode==="send"){
    const sent=await finalizeAndSendInvoice(context,invoice.id);
    if(!sent.ok){
      return {error:sent.error,values:prepared.values};
    }
    redirect(`/app/${slug}/invoices/${invoice.id}?success=${encodeURIComponent("Invoice created and emailed")}&publicLink=${encodeURIComponent(sent.publicUrl)}`);
  }
  redirect(`/app/${slug}/invoices/${invoice.id}?success=Invoice+created`);
}

export async function updateInvoice(slug:string,invoiceId:string,_state:InvoiceActionState,data:FormData):Promise<InvoiceActionState>{
  const context=await requireWorkspaceCapability(slug,"invoices");
  if(!canManageFinancials(context.role))return {error:"You do not have permission to edit invoices."};
  const {data:current}=await context.supabase.from("invoices").select("status,job_id,subtotal_cents,discount_total_cents,discount_snapshot").eq("id",invoiceId).eq("business_id",context.business.id).eq("is_deleted",false).maybeSingle();
  if(!current)return {error:"Invoice not found."};
  if(current.status!=="draft")return {error:"Only draft invoices can be edited. Paid invoices are immutable."};
  if(current?.job_id&&await isMixedBookingJob(context.supabase,context.business.id,current.job_id))return {error:"The accepted mixed-booking invoice is read-only."};
  const prepared=await prepare(data,context,invoiceId);
  if(!prepared.payload||!prepared.lines||!prepared.fees||!prepared.totals)return {error:prepared.error,fieldErrors:prepared.errors,values:prepared.values};
  if(!text(data,"promoCode")&&current.discount_snapshot&&Number(current.subtotal_cents)===prepared.payload.subtotal_cents&&Number(current.discount_total_cents)===prepared.payload.discount_total_cents)prepared.payload.discount_snapshot=current.discount_snapshot;
  const {error}=await context.supabase.from("invoices").update({...prepared.payload,updated_by:context.user.id}).eq("id",invoiceId).eq("business_id",context.business.id).eq("status","draft");
  if(error){console.error("Invoice update failed",{code:error.code,invoiceId,businessId:context.business.id});return {error:"The invoice could not be saved.",values:prepared.values};}
  const childError=await replaceChildren(context,invoiceId,prepared);
  if(childError)return {error:"Invoice details saved, but line items could not be replaced.",values:prepared.values};
  await context.supabase.from("invoice_events").insert({business_id:context.business.id,invoice_id:invoiceId,event_type:"updated",actor_user_id:context.user.id});
  redirect(path(slug,invoiceId,"success","Invoice updated"));
}

export async function sendInvoice(slug:string,invoiceId:string){
  const context=await requireWorkspaceCapability(slug,"invoices");
  const {role}=context;
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const sent=await finalizeAndSendInvoice(context,invoiceId);
  if(!sent.ok)redirect(path(slug,invoiceId,"error",sent.error));
  redirect(`/app/${slug}/invoices/${invoiceId}?success=${encodeURIComponent("Invoice marked sent")}&publicLink=${encodeURIComponent(sent.publicUrl)}`);
}

export async function resendInvoice(slug:string,invoiceId:string){
  const context=await requireWorkspaceCapability(slug,"invoices");
  const {supabase,business,user,role}=context;
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const {data:invoice}=await supabase.from("invoices").select("status").eq("id",invoiceId).eq("business_id",business.id).maybeSingle();
  if(!invoice||!["sent","viewed","partially_paid","overdue"].includes(invoice.status))redirect(path(slug,invoiceId,"error","This invoice cannot be resent"));
  const token=generatePublicDocumentToken(),tokenHash=await publicDocumentTokenHash(token);
  const expiresAt=new Date(Date.now()+365*24*60*60*1000).toISOString();
  const {error}=await supabase.from("invoices").update({
    public_token_hash:tokenHash,public_token_expires_at:expiresAt,public_token_revoked_at:null,updated_by:user.id,
  }).eq("id",invoiceId).eq("business_id",business.id);
  if(error){console.error("Invoice portal link rotation failed",{code:error.code,businessId:business.id,invoiceId});redirect(path(slug,invoiceId,"error","A new secure invoice link could not be created"));}
  await supabase.from("invoice_events").insert({business_id:business.id,invoice_id:invoiceId,event_type:"sent",actor_user_id:user.id,metadata:{resend:true}});
  const origin=await resolvePublicInvoiceOrigin(context);
  await sendInvoiceFinancialEmail(invoiceId,"payment_link_sent",{publicUrl:`${origin}/invoice/${token}`});
  redirect(`/app/${slug}/invoices/${invoiceId}?success=${encodeURIComponent("New secure invoice link created")}&publicLink=${encodeURIComponent(`${origin}/invoice/${token}`)}`);
}

export async function duplicateInvoice(slug:string,invoiceId:string){
  const {supabase,business,user,role}=await requireWorkspaceCapability(slug,"invoices");
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const [{data:source},{data:lines},{data:fees}]=await Promise.all([
    supabase.from("invoices").select("*").eq("id",invoiceId).eq("business_id",business.id).maybeSingle(),
    supabase.from("invoice_line_items").select("*").eq("invoice_id",invoiceId).eq("business_id",business.id).order("sort_order"),
    supabase.from("invoice_fees").select("*").eq("invoice_id",invoiceId).eq("business_id",business.id).order("sort_order"),
  ]);
  if(!source)redirect(`/app/${slug}/invoices?error=Invoice+not+found`);
  if(source.job_id&&await isMixedBookingJob(supabase,business.id,source.job_id))
    redirect(path(slug,invoiceId,"error","Create invoices for mixed rentals from the accepted booking."));
  const number=await nextInvoiceNumberWithFallback(supabase,business.id);
  if(!number)redirect(path(slug,invoiceId,"error","Invoice numbering is unavailable right now"));
  const copy={...source};
  for(const key of ["id","created_at","updated_at","invoice_number","request_key","source_key","public_token_hash","public_token_expires_at","public_token_revoked_at"] as const)delete copy[key];
  const {data:invoice,error}=await supabase.from("invoices").insert({...copy,business_id:business.id,invoice_number:number,status:"draft",title:`${source.title} (copy)`,estimate_id:null,amount_paid_cents:0,amount_refunded_cents:0,balance_due_cents:source.grand_total_cents,sent_at:null,viewed_at:null,paid_at:null,voided_at:null,created_by:user.id,updated_by:user.id}).select("id").single();
  if(error||!invoice)redirect(path(slug,invoiceId,"error","Invoice could not be duplicated"));
  await Promise.all([
    supabase.from("invoice_line_items").insert((lines??[]).map((line)=>{
      const copy={...line,invoice_id:invoice.id,estimate_line_item_id:null};
      delete copy.id;delete copy.created_at;delete copy.updated_at;
      return copy;
    })),
    (fees??[]).length?supabase.from("invoice_fees").insert((fees??[]).map((fee)=>{
      const copy={...fee,invoice_id:invoice.id};delete copy.id;delete copy.created_at;return copy;
    })):Promise.resolve(),
  ]);
  await supabase.from("invoice_events").insert({business_id:business.id,invoice_id:invoice.id,event_type:"created",actor_user_id:user.id,metadata:{duplicated_from:invoiceId}});
  redirect(`/app/${slug}/invoices/${invoice.id}?success=Invoice+duplicated`);
}

export async function voidInvoice(slug:string,invoiceId:string,data:FormData){
  const {supabase,business,user,role}=await requireWorkspaceCapability(slug,"invoices");
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const reason=text(data,"reason");
  if(!reason)redirect(path(slug,invoiceId,"error","Enter a reason before voiding the invoice"));
  const {error}=await supabase.from("invoices").update({status:"void",voided_at:new Date().toISOString(),voided_by:user.id,void_reason:reason,public_token_revoked_at:new Date().toISOString(),updated_by:user.id})
    .eq("id",invoiceId).eq("business_id",business.id).in("status",["draft","sent","viewed","overdue"]);
  if(error)redirect(path(slug,invoiceId,"error","Invoice could not be voided"));
  await supabase.from("invoice_events").insert({business_id:business.id,invoice_id:invoiceId,event_type:"voided",actor_user_id:user.id,metadata:{reason}});
  redirect(path(slug,invoiceId,"success","Invoice voided"));
}

export async function recordOfflinePayment(slug:string,invoiceId:string,data:FormData){
  const {supabase,business,role}=await requireWorkspaceCapability(slug,"invoices");
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const amount=parseCurrencyToCents(text(data,"amount")),requestKey=text(data,"requestKey");
  if(amount===null||amount<=0)redirect(path(slug,invoiceId,"error","Enter a valid payment amount"));
  if(!/^[0-9a-f-]{36}$/i.test(requestKey))redirect(path(slug,invoiceId,"error","Refresh before recording the payment"));
  const receivedLocal=text(data,"receivedAt");
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(receivedLocal))redirect(path(slug,invoiceId,"error","Enter a valid received date and time"));
  const [receivedDate,receivedTime]=receivedLocal.split("T");
  const receivedAt=zonedDateTimeToUtc(receivedDate,receivedTime,business.timezone);
  const {error}=await supabase.rpc("record_invoice_offline_payment",{
    p_business_id:business.id,p_invoice_id:invoiceId,p_amount_cents:amount,p_method:text(data,"method"),
    p_received_at:receivedAt.toISOString(),p_reference:text(data,"reference"),
    p_notes:text(data,"notes"),p_idempotency_key:requestKey,
  });
  if(error){console.error("Offline invoice payment failed",{code:error.code,message:error.message,businessId:business.id,invoiceId});const message=error.code==="23514"?"Payment exceeds the balance or the invoice cannot accept payments.":["PGRST202","42883"].includes(error.code??"")?"Payment recording is not available yet. Apply the required invoice payment migration.":error.code==="42501"?"You do not have permission to record this payment.":"Payment could not be recorded. Please try again or contact support.";redirect(path(slug,invoiceId,"error",message));}
  const {data:payment}=await supabase.from("payments").select("id").eq("business_id",business.id).eq("idempotency_key",requestKey).maybeSingle();
  if(payment){await sendInvoiceFinancialEmail(invoiceId,"receipt_sent",{paymentId:payment.id});await sendRentalLifecycleSms({paymentId:payment.id,type:"payment_receipt"}).catch(()=>console.error("Rental payment receipt SMS failed",{businessId:business.id,invoiceId,paymentId:payment.id}));}
  revalidatePath(`/app/${slug}/invoices/${invoiceId}`);
  redirect(path(slug,invoiceId,"success","Offline payment recorded"));
}

export async function voidOfflinePayment(slug:string,invoiceId:string,paymentId:string,data:FormData){
  const {supabase,business,role}=await requireWorkspaceCapability(slug,"invoices");
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const reason=text(data,"reason");
  if(reason.length<3)redirect(path(slug,invoiceId,"error","Enter a payment void reason"));
  const {error}=await supabase.rpc("void_invoice_offline_payment",{
    p_business_id:business.id,p_payment_id:paymentId,p_reason:reason,
  });
  if(error){
    console.error("Offline payment void failed",{code:error.code,businessId:business.id,invoiceId,paymentId});
    redirect(path(slug,invoiceId,"error","This offline payment could not be voided"));
  }
  revalidatePath(`/app/${slug}/invoices/${invoiceId}`);
  redirect(path(slug,invoiceId,"success","Offline payment voided"));
}

export async function refundInvoicePayment(slug:string,invoiceId:string,paymentId:string,data:FormData){
  const {supabase,business,role}=await requireWorkspaceCapability(slug,"invoices");
  if(!canManageFinancials(role))redirect(path(slug,invoiceId,"error","Permission denied"));
  const amount=parseCurrencyToCents(text(data,"amount")),reason=text(data,"reason");
  const method=text(data,"refundMethod"),requestKey=text(data,"requestKey");
  if(amount===null||amount<=0)redirect(path(slug,invoiceId,"error","Enter a valid refund amount"));
  if(reason.length<3)redirect(path(slug,invoiceId,"error","Enter a refund reason"));
  if(!["provider","offline"].includes(method))redirect(path(slug,invoiceId,"error","Choose a valid refund method"));
  if(!/^[0-9a-f-]{36}$/i.test(requestKey))redirect(path(slug,invoiceId,"error","Refresh before issuing the refund"));
  const {data:payment,error:paymentError}=await supabase.from("payments")
    .select("id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,amount_cents,refunded_amount_cents,status")
    .eq("id",paymentId).eq("invoice_id",invoiceId).eq("business_id",business.id).maybeSingle();
  if(paymentError||!payment)redirect(path(slug,invoiceId,"error","Payment not found"));
  const {data:booking,error:bookingError}=payment.booking_id||payment.job_id
    ?await supabase.from("bookings").select("id").eq("business_id",business.id)
      .eq(payment.booking_id?"id":"job_id",payment.booking_id??payment.job_id).limit(1).maybeSingle()
    :{data:null,error:null};
  if(bookingError)redirect(path(slug,invoiceId,"error","Booking verification failed"));
  if(booking)redirect(`/app/${encodeURIComponent(slug)}/financials/refunds/${booking.id}`);

  const refundable=Number(payment.amount_cents)-Number(payment.refunded_amount_cents);
  if(!["succeeded","partially_refunded"].includes(payment.status)||amount>refundable){
    redirect(path(slug,invoiceId,"error","Refund exceeds the refundable payment amount"));
  }
  if(method==="provider"&&(payment.provider!=="stripe"||!payment.provider_account_id||!payment.provider_payment_intent_id)){
    redirect(path(slug,invoiceId,"error","A provider refund is unavailable for this payment"));
  }
  const {data:refundId,error:requestError}=await supabase.rpc("create_invoice_refund_request",{
    p_business_id:business.id,p_payment_id:payment.id,p_amount_cents:amount,p_refund_method:method,
    p_reason:reason,p_internal_notes:text(data,"notes"),p_offline_reference:text(data,"reference"),
    p_idempotency_key:requestKey,
  });
  if(requestError||!refundId){
    console.error("Invoice refund request failed",{code:requestError?.code,businessId:business.id,invoiceId,paymentId});
    redirect(path(slug,invoiceId,"error","The refund request could not be created"));
  }
  let status:"pending"|"requires_action"|"succeeded"|"failed"|"canceled"="succeeded";
  let providerRefundId:string|null=null,failureMessage:string|null=null;
  if(method==="provider"){
    try{
      const stripe=stripeClient();
      const refund=await stripe.refunds.create({
        payment_intent:payment.provider_payment_intent_id,amount,
        metadata:{servonas_kind:"invoice_refund",refund_id:String(refundId),invoice_id:invoiceId},
      },{stripeAccount:payment.provider_account_id,idempotencyKey:`servonas-refund-${business.id}-${refundId}`});
      providerRefundId=refund.id;
      status=refund.status==="succeeded"?"succeeded":refund.status==="failed"?"failed":
        refund.status==="canceled"?"canceled":refund.status==="requires_action"?"requires_action":"pending";
      failureMessage=refund.failure_reason??null;
    }catch(error){
      const detail=stripeProviderError(error);
      status="failed";failureMessage=detail.message;
      console.error("Stripe invoice refund failed",{businessId:business.id,invoiceId,paymentId,refundId,...detail});
    }
  }
  const {error:reconcileError}=await supabase.rpc("reconcile_invoice_refund",{
    p_business_id:business.id,p_refund_id:refundId,p_status:status,
    p_provider_refund_id:providerRefundId,p_failure_message:failureMessage,
    p_completed_at:status==="succeeded"?new Date().toISOString():null,
  });
  if(reconcileError){
    console.error("Invoice refund reconciliation failed",{code:reconcileError.code,businessId:business.id,invoiceId,paymentId,refundId,status});
    redirect(path(slug,invoiceId,"error","The refund status could not be recorded. Do not retry until the payment history is checked."));
  }
  if(status==="succeeded")await sendInvoiceFinancialEmail(invoiceId,"refund_issued",{refundId:String(refundId),paymentId});
  revalidatePath(`/app/${slug}/invoices/${invoiceId}`);
  if(status==="failed")redirect(path(slug,invoiceId,"error","The refund failed. No invoice balance was changed."));
  redirect(path(slug,invoiceId,"success",status==="succeeded"?"Refund recorded":"Refund submitted; provider confirmation is pending"));
}
