import { readAcceptedRentalSetup } from "@/lib/rentalSetupService";
import {MixedBookingLines} from "@/components/MixedBookingLines";
import {mixedBookingBalance,mixedBookingMayConfirm,resolveMixedBookingPresentation} from "@/lib/rentalBookingPresentation";
import {authoritativeBookingBalance} from "@/lib/financial/rentalCompletionBalance";
import { notFound } from "next/navigation";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
export const dynamic = "force-dynamic";
function money(cents: number) { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((cents || 0) / 100); }
export default async function ReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const supabase = getSupabaseAdmin(); if (!supabase) notFound();
  const { data } = await supabase.from("bookings").select("id,business_id,booking_number,status,subtotal_cents,tax_cents,delivery_fee_cents,refunded_cents,tax_snapshot,booking_bundle_selections(rental_subtotal_cents,bundle_snapshot,selection_snapshot),total_cents,deposit_cents,amount_paid_cents,discount_cents,balance_due_cents,paid_at,businesses(name),customers(first_name,last_name,email),booking_items(rental_date,unit_price_cents,operator_selected,operator_billable_hours,operator_hourly_rate_cents,operator_charge_cents,inventory_items(name))").eq("receipt_token", token).single();
  if (!data) notFound();
  const customer = Array.isArray(data.customers) ? data.customers[0] : data.customers, business = Array.isArray(data.businesses) ? data.businesses[0] : data.businesses;
  const setup=readAcceptedRentalSetup(data.tax_snapshot);
  const setupLine=setup?.selected&&<div className="receipt-row"><span>{setup.name}</span><strong>{money(setup.feeCents)}</strong></div>;
  const mixed=resolveMixedBookingPresentation(data.booking_bundle_selections);
  if(mixed){
    const balance=mixedBookingBalance(data);
    if(balance.received<=0||!await mixedBookingMayConfirm(supabase,data.business_id,data.id,data.status))notFound();
    return <main className="section alt"><div className="container"><div className="form-card receipt-card">
      <span className="eyebrow">Payment receipt</span><h1>{business?.name||"Payment receipt"}</h1>
      <p>Reservation <strong>#{data.booking_number}</strong></p><MixedBookingLines lines={mixed.lines}/>{setupLine}
      {[[ "Rental subtotal",mixed.subtotalCents],["Discount",data.discount_cents],["Delivery",data.delivery_fee_cents],["Sales tax",data.tax_cents],["Total",data.total_cents],["Total paid",balance.received],["Remaining balance",balance.due]].map(([label,amount])=><div className="receipt-row" key={label}><span>{label}</span><strong>{label==="Discount"&&Number(amount)>0?"−":""}{money(Number(amount))}</strong></div>)}
    </div></div></main>;
  }
  // `deposit_cents` is only the initial payment. Include later recorded balance
  // payments so a paid-in-full receipt tells the complete payment story.
  const amountPaidCents = Math.max(0, Number(data.amount_paid_cents ?? 0) - Math.min(Number(data.refunded_cents ?? 0), Number(data.amount_paid_cents ?? 0)));
  const remainingBalanceCents = authoritativeBookingBalance(data.total_cents, data.amount_paid_cents, data.balance_due_cents, data.refunded_cents);
  const depositPaidCents = Math.min(amountPaidCents, Math.max(0, Number(data.deposit_cents ?? 0)));
  const balancePaymentCents = Math.max(0, amountPaidCents - depositPaidCents);
  return <main className="section alt"><div className="container"><div className="form-card receipt-card"><span className="eyebrow">Payment receipt</span><h1>{business?.name || "Payment receipt"}</h1><p>Reservation <strong>#{data.booking_number}</strong></p><p>{customer?.first_name} {customer?.last_name}<br/>{customer?.email}</p><hr/>{(data.booking_items ?? []).map((item, i) => { const inv = Array.isArray(item.inventory_items) ? item.inventory_items[0] : item.inventory_items; return <div key={i}><div className="receipt-row"><span>{inv?.name}<br/><small>{item.rental_date}</small></span><strong>{money(item.unit_price_cents)}</strong></div>{item.operator_selected&&<div className="receipt-row"><span><small>Professional Operator · {item.operator_billable_hours} hour{item.operator_billable_hours===1?"":"s"} × {money(item.operator_hourly_rate_cents ?? 0)}/hour</small></span><strong>{money(item.operator_charge_cents)}</strong></div>}</div>; })}{setupLine}<hr/><div className="receipt-row"><span>Rental total</span><strong>{money(data.total_cents)}</strong></div><div className="receipt-row"><span>Discount</span><strong>-{money(data.discount_cents)}</strong></div><div className="receipt-row"><span>Deposit paid</span><strong>{money(depositPaidCents)}</strong></div>{balancePaymentCents>0&&<div className="receipt-row"><span>Balance payment received</span><strong>{money(balancePaymentCents)}</strong></div>}<div className="receipt-row"><span><strong>Total paid</strong></span><strong>{money(amountPaidCents)}</strong></div><div className="receipt-row"><span>Remaining balance</span><strong>{money(remainingBalanceCents)}</strong></div><p className="muted">Status: {data.status.replaceAll("_", " ")}</p></div></div></main>;
}
