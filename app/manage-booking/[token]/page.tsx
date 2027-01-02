import {committedAmendmentHistory} from "@/lib/bookingManage/committedAmendmentHistory";
import {buildRentalEquipmentManifest} from "@/lib/rentalEquipmentManifest";
import {acceptedPricePresentation} from "@/lib/bookingManage/acceptedPricePresentation";
import {AcceptedPriceLines} from "@/components/AcceptedPriceLines";
import {authorizationContext,authorizationCurrent,authorizationAcceptedCurrent,savedAuthorizationCard} from "@/lib/bookingManage/paymentAuthorization";
import {CustomerPaymentAuthorization} from "@/components/CustomerPaymentAuthorization";
import {bookingPaymentNeedsReview,paymentReconciliationMessage} from "@/lib/bookingManage/paymentSafety";
import { readAcceptedRentalSetup } from "@/lib/rentalSetupService";
import {MixedBookingLines} from "@/components/MixedBookingLines";
import {mixedBookingBalance,mixedBookingStatus,resolveMixedBookingPresentation} from "@/lib/rentalBookingPresentation";
import {publicMoney} from "@/lib/publicBookingNumbers";
import { notFound } from "next/navigation";
import { resolveBookingManageToken } from "@/lib/bookingManage/tokens";
import { ManageBookingCardUpdate } from "@/components/ManageBookingCardUpdate";
import { ManageBookingReuseCheckout } from "@/components/ManageBookingReuseCheckout";
import { ManageBookingAddRental } from "@/components/ManageBookingAddRental";
import { ManageBookingPayNow } from "@/components/ManageBookingPayNow";
import { ManageBookingDeliveryAddress } from "@/components/ManageBookingDeliveryAddress";
import { MapLocationLink } from "@/components/MapLocationLink";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { effectiveBookingObligation } from "@/lib/bookingManage/effectiveObligation";
import {canReplaceScheduledCard} from "@/lib/bookingManage/scheduledCardConsent";
import {collectibleDeposit} from "@/lib/bookingManage/depositObligation";
import { recoveryBalance } from "@/lib/bookingManage/recoveryBalance";
export const dynamic = "force-dynamic";
const money=publicMoney;
const relation = <T,>(value: T | T[] | null) => Array.isArray(value) ? value[0] ?? null : value;
const time = (value: string | null) => { const [hour = "0", minute = "00"] = String(value ?? "").split(":"); const h = Number(hour); return `${h % 12 || 12}:${minute} ${h >= 12 ? "PM" : "AM"}`; };
export default async function ManageBookingPage({ params,searchParams }: { params: Promise<{ token: string }>;searchParams:Promise<{authorization?:string}> }) {
  const {authorization:authorizationId}=await searchParams;
  const { token } = await params, access = await resolveBookingManageToken(token), db = getSupabaseAdmin();
  if (!access || !db) notFound();
  // Keep the access-critical booking lookup independent from optional nested
  // relations. A missing PostgREST relationship or a not-yet-applied optional
  // migration must not turn a valid manage link into a misleading 404.
  const { data: booking, error: bookingError } = await db.from("bookings").select("booking_number,status,payment_request_expires_at,payment_request_never_expires,event_start_time,event_end_time,rental_starts_at,rental_ends_at,job_id,delivery_address,delivery_city,delivery_state,delivery_zip,subtotal_cents,discount_cents,tax_cents,delivery_fee_cents,total_cents,deposit_cents,amount_paid_cents,refunded_cents,balance_due_cents,balance_charge_scheduled_for,final_payment_authorized_at,final_payment_authorization_version,payment_reconciliation_status,updated_at,tax_snapshot,business_id,customer_id").eq("id", access.booking_id).eq("business_id", access.business_id).maybeSingle();
  if (bookingError) console.error("Manage booking lookup failed", { bookingId: access.booking_id, businessId: access.business_id, code: bookingError.code, message: bookingError.message });
  if (!booking) notFound();
  if (booking.status==="expired") return <main className="manage-booking-portal"><div className="manage-booking-shell"><section className="manage-booking-card"><h1>This booking has expired</h1><p>Contact the rental business to reopen your booking. Your existing link can be used again if the business revives it.</p></section></div></main>;
  const [{ data: business }, { data: customer }, { data: itemsData }, { data: bundle }, { data: linkedJob }, { data: amendmentEvents }] = await Promise.all([
    db.from("businesses").select("name,timezone").eq("id", access.business_id).maybeSingle(),
    db.from("customers").select("first_name,last_name,email,phone").eq("business_id",access.business_id).eq("id", booking.customer_id).maybeSingle(),
    db.from("booking_items").select("id,inventory_item_id,quantity,rental_date,unit_price_cents,item_name_snapshot,inventory_items(name)").eq("booking_id", access.booking_id),
    db.from("booking_bundle_selections").select("rental_subtotal_cents,bundle_snapshot,selection_snapshot").eq("business_id", access.business_id).eq("booking_id", access.booking_id).maybeSingle(),
    booking.job_id ? db.from("jobs").select("starts_at,ends_at").eq("business_id",access.business_id).eq("id", booking.job_id).maybeSingle() : Promise.resolve({ data: null }),
    db.from("booking_amendment_revision_events").select("revision_id,to_status,created_at").eq("business_id", access.business_id).eq("booking_id", access.booking_id).eq("to_status","committed").order("created_at",{ascending:true}).limit(100)
  ]);
  const {data:chargeLines}=await db.from("booking_charge_lines").select("id,name_snapshot,description_snapshot,quantity,unit_price_cents,total_cents").eq("business_id",access.business_id).eq("booking_id",access.booking_id).order("created_at");
  const items = itemsData ?? [], firstItem = items[0], timeZone = business?.timezone || "America/Phoenix", displayStartTime = linkedJob?.starts_at ? new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(linkedJob.starts_at)) : booking.event_start_time, displayEndTime = linkedJob?.ends_at ? new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(linkedJob.ends_at)) : booking.event_end_time;
  const rentalDate = firstItem?.rental_date ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(new Date(`${firstItem.rental_date}T12:00:00`)) : "Rental date to be confirmed";
  const mixed=resolveMixedBookingPresentation(bundle), setup=readAcceptedRentalSetup(booking.tax_snapshot), setupPurchased=setup?.selected;
  const {data:attempt}=mixed?await db.from("mixed_checkout_payment_state").select("status").eq("business_id",access.business_id).eq("booking_id",access.booking_id).maybeSingle():{data:null};
  const effective=effectiveBookingObligation({base:{subtotalCents:Number(booking.subtotal_cents??0),discountCents:Number(booking.discount_cents??0),taxCents:Number(booking.tax_cents??0),totalCents:Number(booking.total_cents??0),amountPaidCents:Number(booking.amount_paid_cents??0),refundedCents:Number(booking.refunded_cents??0)}});
  const acceptedPrices=mixed&&!setupPurchased&&!chargeLines?.length?acceptedPricePresentation(booking.tax_snapshot,{
   subtotal:booking.subtotal_cents,discount:booking.discount_cents,delivery:booking.delivery_fee_cents,
   tax:booking.tax_cents,total:booking.total_cents
  },mixed.lines.map(line=>({id:line.id,name:line.name,quantity:line.quantity,package:line.components.length>0}))):null;
  // Reuse the operational manifest's physical-resource reconciliation.
  // The customer view never receives inventory costs or operational progress.
  const allocations=bundle?.bundle_snapshot?.version===2?await db.from("booking_inventory_reservations")
   .select("booking_item_id,listing_inventory_item_id,resource_inventory_item_id,quantity,resource_name_snapshot")
   .eq("business_id",access.business_id).eq("booking_id",access.booking_id).not("booking_item_id","is",null):null;
  const manifest=allocations&&!allocations.error?buildRentalEquipmentManifest({
   items:items.map((item:any)=>({id:item.id,inventory_item_id:item.inventory_item_id,quantity:item.quantity,item_name_snapshot:item.item_name_snapshot})),
   allocations:allocations.data??[],bundle:bundle?.bundle_snapshot,selection:bundle?.selection_snapshot,
   accessories:[],photos:new Map(),progress:[],taxSnapshot:booking.tax_snapshot,pickupAt:null,editable:false
  }):null;
  const depositDue=collectibleDeposit(booking);
  const payment=booking.status==="pending_payment"?{received:Number(booking.amount_paid_cents??0),due:depositDue??0}:mixed?mixedBookingBalance(booking):{received:effective.amountPaidCents-effective.refundedCents,due:effective.collectableBalanceCents};
  const needsReview=booking.payment_reconciliation_status==="reconciliation_required"||(booking.status==="pending_payment"?depositDue===null:!mixed&&recoveryBalance(booking)===null)||await bookingPaymentNeedsReview(db,access.business_id,booking.job_id);
  const claimHistory=await db.from("p0_booking_checkout_claims").select("id,status")
    .eq("business_id",access.business_id).eq("booking_id",access.booking_id).eq("status","active").limit(1);
  const reuseRequired=booking.status!=="pending_payment"&&Boolean(claimHistory.error||claimHistory.data?.length);
  // One-time recovery uses Checkout and never changes the scheduled card.
  const canUpdateCard=canReplaceScheduledCard(booking)&&bundle?.bundle_snapshot?.version!==2;
  const rentalEndDate=mixed&&booking.rental_starts_at&&booking.rental_ends_at?new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone}).formatRange(new Date(booking.rental_starts_at),new Date(booking.rental_ends_at)):null;
  const scheduled = Number(payment.due)>0&&!needsReview&&booking.final_payment_authorized_at&&booking.balance_charge_scheduled_for&&new Date(booking.balance_charge_scheduled_for).getTime()>Date.now() ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(booking.balance_charge_scheduled_for)) : null;
  const address = [booking.delivery_address, booking.delivery_city, [booking.delivery_state, booking.delivery_zip].filter(Boolean).join(" ")].filter(Boolean);
  const authorization=authorizationId?await authorizationContext(token,authorizationId):null;
  const currentAuthorization=authorization&&authorizationCurrent(authorization.authorization,authorization.booking)?authorization:null;
  const authorizationCard=currentAuthorization?await savedAuthorizationCard(currentAuthorization.account,currentAuthorization.authorization.stripe_customer_id,currentAuthorization.authorization.stripe_payment_method_id):null;
  const authorizationDate=currentAuthorization?`${new Intl.DateTimeFormat("en-US",{dateStyle:"long",timeStyle:"short",timeZone}).format(new Date(currentAuthorization.authorization.charge_at))} (${timeZone})`:"";
  const setupPanel=setupPurchased?<section className="manage-booking-card"><h2>{setup.name}</h2><p>{setup.description||"Setup and teardown service purchased."}</p><p><strong>Service charge: {money(Number(setup.feeCents??0))}</strong></p><p>Included equipment: {setup.equipment.map(({key,quantity:value})=>`${value} × ${key}`).join(", ")}</p></section>:null;
  return <main className="manage-booking-portal"><div className="manage-booking-shell">
    <header className="manage-booking-header"><p>Manage booking</p><div><strong>{business?.name}</strong><span>Reservation #{booking.booking_number}</span><b className="manage-booking-status">{!mixed&&!needsReview&&["confirmed","paid","completed"].includes(booking.status)&&Number(payment.due)===0?"Paid":mixedBookingStatus(booking.status,attempt?.status)}</b></div></header>
    {currentAuthorization&&authorizationId?<CustomerPaymentAuthorization token={token} requestId={authorizationId}
     amount={Number(currentAuthorization.authorization.amount_cents)} date={authorizationDate} card={authorizationCard}/>:
     authorization&&authorizationAcceptedCurrent(authorization.authorization,authorization.booking)?<section className="manage-booking-card"><p role="status">Automatic payment authorized. No charge was made by this authorization.</p></section>:
     authorizationId?<section className="manage-booking-card"><p role="alert">This authorization has expired or the booking changed. Contact the rental business for a new link.</p></section>:null}
    {setupPanel}    <section className="manage-booking-card manage-booking-summary"><div><span className="manage-booking-date">{rentalEndDate??rentalDate}</span><p>{time(displayStartTime)} – {time(displayEndTime)}</p></div><address><MapLocationLink address={address.join(", ")}>{address.map((part, index) => <span key={index}>{part}</span>)}</MapLocationLink></address><div className="manage-booking-customer"><span>{[customer?.first_name, customer?.last_name].filter(Boolean).join(" ")}</span>{customer?.email && <span>{customer.email}</span>}{customer?.phone && <span>{customer.phone}</span>}</div></section>
    <section className="manage-booking-card"><h2>Your rental</h2>{acceptedPrices&&mixed?<AcceptedPriceLines presentation={acceptedPrices} sourceLines={mixed.lines}/>:<div className="manage-booking-items">{mixed?<MixedBookingLines lines={mixed.lines}/>:<>{bundle&&<div><strong>{String(bundle.bundle_snapshot?.name??"Rental package")}</strong><span>Selected equipment listed below</span><b>{money(Number(bundle.rental_subtotal_cents))}</b></div>}{items.map((item: any) => { const inventory = relation(item.inventory_items); return <div key={item.id}><strong>{item.item_name_snapshot??inventory?.name}</strong><span>Qty {item.quantity}</span>{!bundle&&<b>{money(item.unit_price_cents * item.quantity)}</b>}</div>; })}</>}{(chargeLines??[]).map((line:any)=><div key={line.id}><span><strong>{line.name_snapshot}</strong>{line.description_snapshot&&<small>{line.description_snapshot}</small>}</span><span>Qty {line.quantity}</span><b>{money(line.total_cents)}</b></div>)}</div>}<ManageBookingAddRental token={token} eligible={bundle?.bundle_snapshot?.version!==2&&["pending_payment","paid","confirmed"].includes(booking.status)}/></section>
    {!!committedAmendmentHistory(amendmentEvents).length&&<section className="manage-booking-card">
     <h2>Booking change history</h2><ol>{committedAmendmentHistory(amendmentEvents).map(event=><li key={event.revisionId}>
      Change committed · {new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone}).format(new Date(event.committedAt))}
     </li>)}</ol></section>}
    {manifest?.status==="ready"&&<section className="manage-booking-card"><h2>Equipment quantities</h2>
     <ul>{manifest.rows.filter(row=>row.key.startsWith("inventory:")).map(row=><li key={row.key}>{row.quantity} × {row.name??"Rental item"}</li>)}</ul>
     {mixed?.lines.some(line=>line.components.length>0)&&<details><summary>Package contents</summary>
      {mixed.lines.filter(line=>line.components.length>0).map(line=><p key={line.id}>{line.quantity} × {line.name} · {line.components.map(part=>`${part.quantity} × ${part.name}`).join(", ")} per package</p>)}
     </details>}</section>}
    <section className="manage-booking-card manage-booking-payment"><h2>Payment</h2><dl><div><dt>Subtotal</dt><dd>{money(effective.subtotalCents-(setupPurchased?setup.feeCents:0))}</dd></div>{Number(effective.discountCents)>0&&<div><dt>Total savings</dt><dd>−{money(effective.discountCents)}</dd></div>}<div><dt>Delivery</dt><dd>{money(booking.delivery_fee_cents)}</dd></div><div><dt>{booking.tax_snapshot?.settings?.displayMode==="inclusive"?"Sales tax included":"Sales tax"}</dt><dd>{money(effective.taxCents)}</dd></div><div className="manage-booking-total"><dt>Total</dt><dd>{money(effective.totalCents)}</dd></div><div><dt>Paid</dt><dd>{money(payment.received)}</dd></div><div className="manage-booking-remaining"><dt>{booking.status==="pending_payment"?"Deposit due now":"Remaining balance"}</dt><dd>{money(payment.due)}</dd></div>{booking.status==="pending_payment"&&<div><dt>Remaining after deposit</dt><dd>{money(booking.balance_due_cents)}</dd></div>}</dl>{!mixed && scheduled && <div className="manage-booking-scheduled"><span>Scheduled payment</span><strong>{scheduled}</strong></div>}{needsReview?<p role="status">{paymentReconciliationMessage}</p>:payment.due>0?<div className="manage-booking-payment-actions">{reuseRequired?(claimHistory.error?<p role="status">Please contact the rental business to review your payment.</p>:<ManageBookingReuseCheckout token={token} amount={Number(payment.due)}/>):bundle?.bundle_snapshot?.version===2?<p>Contact the rental business for payment and booking changes.</p>:<><p>{booking.status==="pending_payment"?"Pay your required deposit securely.":"Pay your remaining balance securely with a new or eligible saved card."}</p><ManageBookingPayNow token={token} bookingRevision={booking.updated_at} balanceCents={Number(payment.due)} label={`Pay ${money(payment.due)} now`} requireFutureAuthorization={booking.status==="pending_payment"&&(Boolean(booking.payment_request_expires_at)||booking.payment_request_never_expires===true)} businessName={business?.name}/></>}{canUpdateCard&&<ManageBookingCardUpdate token={token}/>}</div>:<p className="manage-booking-paid"><strong>Paid in full</strong></p>}</section>
    {bundle?.bundle_snapshot?.version!==2&&<ManageBookingDeliveryAddress token={token} currentDeliveryFeeCents={Number(booking.delivery_fee_cents)} initialAddress={{line1:booking.delivery_address||"",city:booking.delivery_city||"",state:booking.delivery_state||"",postalCode:booking.delivery_zip||"",country:"US"}}/>}
    <section className="manage-booking-card manage-booking-secondary"><h2>Need to make a change?</h2><p>Contact {business?.name} if you need to change your date, time, or rental items.</p></section>
    <section className="manage-booking-card manage-booking-secondary"><h2>Cancellation</h2><p>Cancellation requests are reviewed by the business.</p></section>
  </div></main>;
}
