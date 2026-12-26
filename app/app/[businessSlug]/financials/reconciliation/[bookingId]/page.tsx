import { AdminRentalSetupSection } from "@/components/AdminRentalSetupSection";
import Link from "next/link";
import {notFound} from "next/navigation";
import {WorkspaceNav} from "../../../WorkspaceNav";
import {MixedBookingLines} from "@/components/MixedBookingLines";
import {requireFinancialWorkspaceCapability} from "@/lib/workspace";
import {resolveMixedRecovery} from "../actions";
import {canManageBusiness,canManageFinancials as canManageCustomers} from "@/lib/access";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {mixedBookingBalance,mixedBookingStatus,resolveMixedBookingPresentation} from "@/lib/rentalBookingPresentation";
import {publicMoney} from "@/lib/publicBookingNumbers";

export default async function MixedBookingDetails({params,searchParams}:{params:Promise<{businessSlug:string;bookingId:string}>;searchParams:Promise<{recoveryError?:string}>}){
 const {businessSlug,bookingId}=await params;
 const {recoveryError}=await searchParams;
 const {business,role,supabase}=await requireFinancialWorkspaceCapability(businessSlug,"invoices");
 if(!canManageCustomers(role))notFound();
 const {data:booking}=await supabase.from("bookings")
  .select("booking_number,status,total_cents,subtotal_cents,tax_cents,discount_cents,delivery_fee_cents,amount_paid_cents,refunded_cents,balance_due_cents,delivery_address,delivery_city,delivery_state,delivery_zip,event_start_time,event_end_time,tax_snapshot,booking_items(rental_date,inventory_item_id,item_name_snapshot,inventory_items(name)),booking_bundle_selections(rental_subtotal_cents,bundle_snapshot,selection_snapshot)")
  .eq("business_id",business.id).eq("id",bookingId).maybeSingle();
 const mixed=resolveMixedBookingPresentation(booking?.booking_bundle_selections);
 if(!booking||!mixed)notFound();
 const db=getSupabaseAdmin();
 const [{data:attempt},{data:allocations},{data:payments}]=await Promise.all([
  db?db.from("mixed_checkout_payment_state").select("status,resolution_reason,fulfillment_status").eq("business_id",business.id).eq("booking_id",bookingId).maybeSingle():Promise.resolve({data:null}),
  supabase.from("booking_inventory_reservations").select("resource_inventory_item_id,quantity").eq("business_id",business.id).eq("booking_id",bookingId),
  supabase.from("payments").select("id,status,amount_cents,created_at").eq("business_id",business.id).eq("booking_id",bookingId).order("created_at"),
 ]);
 const resources=new Map<string,number>();
 for(const row of allocations??[])resources.set(row.resource_inventory_item_id,(resources.get(row.resource_inventory_item_id)??0)+row.quantity);
 const {data:names}=resources.size?await supabase.from("inventory_items").select("id,name").eq("business_id",business.id).in("id",[...resources.keys()]):{data:[]};
 const balance=mixedBookingBalance(booking);
 return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content">
  <header className="epic3-header"><div><h1>Rental booking #{booking.booking_number}</h1><p>{mixedBookingStatus(booking.status,attempt?.status)}</p></div><Link href={`/app/${businessSlug}/financials/reconciliation`}>Back to reconciliation</Link></header>
  <AdminRentalSetupSection taxSnapshot={booking.tax_snapshot} bookingItems={booking.booking_items} role={role}/>
  <section className="workspace-panel job-summary">
   <p>{booking.booking_items?.[0]?.rental_date} · {booking.event_start_time}–{booking.event_end_time}</p>
   <p>{[booking.delivery_address,booking.delivery_city,booking.delivery_state,booking.delivery_zip].filter(Boolean).join(", ")}</p>
   <h2>Customer charges</h2><MixedBookingLines lines={mixed.lines}/>
   <dl>{[["Rental subtotal",mixed.subtotalCents],["Discount",booking.discount_cents],["Delivery",booking.delivery_fee_cents],["Tax",booking.tax_cents],["Total",booking.total_cents],["Payment received",balance.received],["Remaining balance",balance.due]].map(([label,amount])=><div key={label}><dt>{label}</dt><dd>{publicMoney(amount)}</dd></div>)}</dl>
   <h2>Reserved equipment</h2><ul>{[...resources].map(([id,qty])=><li key={id}>{qty} × {names?.find(row=>row.id===id)?.name??id}</li>)}</ul>
   <h2>Payment history</h2>{attempt?.status&&<p>Attempt status: {attempt.status.replaceAll("_"," ")}</p>}
   {attempt?.resolution_reason&&<p>Recovery reason: {attempt.resolution_reason.replaceAll("_"," ")}</p>}
   {attempt?.fulfillment_status&&<p>Confirmation delivery: {attempt.fulfillment_status.replaceAll("_"," ")}</p>}
   {recoveryError&&<p role="alert">{recoveryError}</p>}
   {canManageBusiness(role)&&booking.status==="pending_payment"&&["ready","invoice_later"].includes(attempt?.status??"")&&
    <form action={resolveMixedRecovery.bind(null,businessSlug,bookingId,"cancel")}><button className="button">Cancel unsubmitted booking</button></form>}
   {canManageBusiness(role)&&["submitted","session_attached","paid_review","terminal_review","released"].includes(attempt?.status??"")&&
    <form action={resolveMixedRecovery.bind(null,businessSlug,bookingId,"recover_session")}>
     <label>Stripe Checkout session ID<input name="sessionId" required autoComplete="off"/></label>
     <button className="button">Verify Stripe session</button>
    </form>}
   {canManageBusiness(role)&&attempt?.status==="refund_required"&&<div>
    <p>Review the connected Stripe charge and issue any required customer refund there. Check for a prior refund first. Application fee reconciliation uses Servonas’s existing fee ledger.</p>
    <form action={resolveMixedRecovery.bind(null,businessSlug,bookingId,"verify_refund")}><button className="button">Verify completed refund</button></form>
   </div>}
   {payments?.length?<ul>{payments.map(payment=><li key={payment.id}>{publicMoney(payment.amount_cents)} · {payment.status} · {payment.created_at.slice(0,10)}</li>)}</ul>:<p>No payment ledger entries are available.</p>}
  </section>
 </section></main>;
}
