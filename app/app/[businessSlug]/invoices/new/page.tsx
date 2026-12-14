import { readAcceptedRentalSetup } from "@/lib/rentalSetupService";
import {MixedBookingLines} from "@/components/MixedBookingLines";
import {mixedBookingBalance,resolveMixedBookingPresentation} from "@/lib/rentalBookingPresentation";
import {publicMoney} from "@/lib/publicBookingNumbers";
import Link from "next/link";
import EstimateForm from "@/components/EstimateForm";
import { canManageFinancials as canManageCustomers } from "@/lib/access";
import { stripePaymentsReady } from "@/lib/stripeConnect";
import { requireFinancialWorkspace } from "@/lib/workspace";
import { WorkspaceNav } from "../../WorkspaceNav";
import { createInvoice,createMixedBookingInvoice,createIndividualSetupInvoice } from "../actions";

export default async function NewInvoice({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<{jobId?:string;review?:string}>}){
  const {businessSlug}=await params,{jobId,review}=await searchParams,{supabase,business,role}=await requireFinancialWorkspace(businessSlug);
  if(!canManageCustomers(role))return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content"><div className="workspace-notice error">Permission denied.</div></section></main>;
  const [{data:customers},{data:locations},{data:jobs},{data:priceItems},{data:billingSettings},{data:paymentAccount},{data:sourceJob},{data:sourceBooking}]=await Promise.all([
    supabase.from("customers").select("id,first_name,last_name,company_name,tax_exempt,tax_exemption_reference").eq("business_id",business.id).eq("is_deleted",false).eq("is_active",true).is("merged_into_customer_id",null).order("last_name"),
    supabase.from("service_locations").select("id,customer_id,location_name,street_address").eq("business_id",business.id).eq("is_deleted",false).eq("is_active",true),
    supabase.from("jobs").select("id,customer_id,job_number,title").eq("business_id",business.id).eq("is_deleted",false).order("created_at",{ascending:false}),
    supabase.from("price_book_items").select("id,name,description,unit_type,default_unit_price_cents,internal_cost_cents,is_taxable,service_id,tax_code").eq("business_id",business.id).eq("is_deleted",false).eq("is_active",true).order("sort_order").order("name"),
    supabase.from("business_billing_settings").select("tax_enabled,default_tax_rate_basis_points,tax_calculation_method,tax_display_mode,default_invoice_item_taxable").eq("business_id",business.id).maybeSingle(),
    supabase.from("business_payment_accounts").select("provider_account_id,charges_enabled,payouts_enabled,onboarding_status").eq("business_id",business.id).eq("provider","stripe").maybeSingle(),
    jobId?supabase.from("jobs").select("id,customer_id,service_location_id,title,status").eq("id",jobId).eq("business_id",business.id).eq("is_deleted",false).maybeSingle():Promise.resolve({data:null}),
    jobId?supabase.from("bookings").select("booking_number,status,tax_snapshot,subtotal_cents,tax_cents,discount_cents,delivery_fee_cents,total_cents,amount_paid_cents,refunded_cents,balance_due_cents,booking_bundle_selections(rental_subtotal_cents,bundle_snapshot,selection_snapshot),booking_items(quantity,unit_price_cents,option_adjustment_cents,duration_adjustment_cents,operator_charge_cents,item_name_snapshot,inventory_items(name,is_taxable))").eq("job_id",jobId).eq("business_id",business.id).maybeSingle():Promise.resolve({data:null}),
  ]);
  const mixed=resolveMixedBookingPresentation(sourceBooking?.booking_bundle_selections);
  const acceptedSetup=readAcceptedRentalSetup(sourceBooking?.tax_snapshot);
  if((mixed||acceptedSetup?.selected)&&sourceBooking&&sourceJob){
    const balance=mixedBookingBalance(sourceBooking);
    return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content">
      <header className="epic3-header"><h1>Rental invoice preview</h1><Link href={`/app/${businessSlug}/invoices`}>Back to invoices</Link></header>
      <section className="workspace-panel"><h2>Booking #{sourceBooking.booking_number}</h2>{mixed&&<MixedBookingLines lines={mixed.lines}/>}{acceptedSetup?.selected&&<p>{acceptedSetup.name}: {publicMoney(acceptedSetup.feeCents)}</p>}
        <dl>{[["Rental subtotal",mixed?.subtotalCents??(sourceBooking.subtotal_cents-(acceptedSetup?.selected?acceptedSetup.feeCents:0))],["Discount",sourceBooking.discount_cents],["Delivery",sourceBooking.delivery_fee_cents],["Tax",sourceBooking.tax_cents],["Total",sourceBooking.total_cents],["Payment received",balance.received],["Remaining balance",balance.due]].map(([label,amount])=><div key={label}><dt>{label}</dt><dd>{label==="Discount"&&Number(amount)>0?"−":""}{publicMoney(amount)}</dd></div>)}</dl>
        {review&&<p role="alert">The accepted booking or its payment requires review before invoicing.</p>}
        {(mixed?sourceBooking.status==="confirmed":["confirmed","paid","completed"].includes(sourceBooking.status))&&sourceJob.status==="completed"?<form action={(mixed?createMixedBookingInvoice:createIndividualSetupInvoice).bind(null,businessSlug,sourceJob.id)}><button className="button">Create draft invoice</button></form>:<p>A confirmed booking and completed job are required to create an invoice.</p>}
      </section></section></main>;
  }
  const rentalLines=(sourceBooking?.booking_items??[]).flatMap((item:any)=>{
    const quantity=Math.max(1,Math.floor(Number(item.quantity)||1));
    const lineTotalCents=Math.max(0,(Number(item.unit_price_cents)||0)+(Number(item.option_adjustment_cents)||0)+(Number(item.duration_adjustment_cents)||0))*quantity+Math.max(0,Number(item.operator_charge_cents)||0);
    const inventoryItem=Array.isArray(item.inventory_items)?item.inventory_items[0]:item.inventory_items;
    const name=String(item.item_name_snapshot||inventoryItem?.name||"Rental item");
    // A one-unit line preserves an exact historical booking total even when an
    // operator charge cannot be evenly divided across a multi-quantity rental.
    const evenlyPriced=lineTotalCents%quantity===0;
    return lineTotalCents>0?[{name,description:evenlyPriced?"":`Quantity: ${quantity}`,quantity:evenlyPriced?String(quantity):"1",unitType:"rental",unitPrice:(lineTotalCents/(evenlyPriced?quantity:1)/100).toFixed(2),internalCost:"0.00",discountType:"none" as const,discountValue:"0",taxable:Boolean(inventoryItem?.is_taxable)}]:[];
  });
  const bookingDiscountCents=Math.max(0,Number(sourceBooking?.discount_cents)||0),deliveryFeeCents=Math.max(0,Number(sourceBooking?.delivery_fee_cents)||0);
  const initial=sourceJob?{customer_id:sourceJob.customer_id,service_location_id:sourceJob.service_location_id,job_id:sourceJob.id,title:sourceJob.title,document_discount_type:bookingDiscountCents?"fixed":"none",document_discount_value:bookingDiscountCents}:undefined;
  const initialFees=deliveryFeeCents?[{name:"Delivery",amount:(deliveryFeeCents/100).toFixed(2)}]:[];
  const onlinePaymentsReady=Boolean(paymentAccount?.provider_account_id&&stripePaymentsReady(paymentAccount??{}));
  return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content"><header className="epic3-header epic3-header-compact"><div><small>Invoices</small><h1>New invoice</h1><p>{sourceJob?"Create and review a customer invoice from this job.":"Create and send an invoice to a customer."}</p></div><Link href={`/app/${businessSlug}/invoices`}>Back to invoices</Link></header>{sourceBooking&&<p className="workspace-notice">Rental items from booking #{sourceBooking.booking_number} were added. Review the invoice before creating it.</p>}<EstimateForm documentType="invoice" newDocument action={createInvoice.bind(null,businessSlug)} customers={customers??[]} locations={locations??[]} jobs={jobs??[]} priceItems={priceItems??[]} businessTaxSettings={{taxEnabled:Boolean(billingSettings?.tax_enabled),calculationMethod:billingSettings?.tax_calculation_method==="automatic"?"automatic":"manual",manualTaxRateBasisPoints:Number(billingSettings?.default_tax_rate_basis_points??0),displayMode:billingSettings?.tax_display_mode==="inclusive"?"inclusive":"exclusive",defaultInvoiceItemTaxable:Boolean(billingSettings?.default_invoice_item_taxable??true)}} onlinePaymentsReady={onlinePaymentsReady} estimate={initial} initialLines={rentalLines} initialFees={initialFees} submitLabel="Create invoice"/></section></main>;
}
