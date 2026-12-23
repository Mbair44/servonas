import type {SupabaseClient} from "@supabase/supabase-js";

type Row = Record<string, any>;
export type RemovalChoice = {bookingItemId: string; quantity: number};
const integer = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;

/** Only independently priced, non-taxable lines created by the package
 * amendment service can be removed. Package contents and ambiguous rows stay locked. */
export function planStandaloneRemoval(input: {
  item: Row; direct: Row[]; items: Row[]; taxLines: Row[]; sources: Row[]; quantity: number;
}) {
  const {item,direct,items,taxLines,sources,quantity} = input;
  const id = String(item.inventory_item_id), before = Number(item.quantity), unit = Number(item.unit_price_cents);
  const matches = direct.filter(x=>x.inventoryItemId===id && x.quantity===before && x.unitPriceCents===unit);
  const aggregate = items.filter(x=>x.inventoryItemId===id);
  if (!integer(before) || !integer(unit) || !Number.isSafeInteger(quantity) || quantity<1 || quantity>before ||
      matches.length!==1 || aggregate.length!==1 || aggregate[0].quantity!==before)
    throw new Error("Package contents or ambiguous quantities require review.");
  const candidates = sources.flatMap(source => {
    const quote=source.pricing_snapshot;
    const lines=quote?.plan?.lines??[], taxes=quote?.deltaTaxLines??[];
    if (!lines.some((l:Row)=>l.inventoryItemId===id && l.unitPriceCents===unit && l.quantity>=before)) return [];
    return taxes.filter((t:Row)=>String(t.id).endsWith(id) && t.taxable===false && t.taxCents===0)
      .map((t:Row)=>({sourceId:source.id,taxLineId:t.id}));
  });
  if(candidates.length!==1) throw new Error("Only separately priced non-taxable additions can be removed.");
  const source=candidates[0], current=taxLines.filter(t=>t.id===source.taxLineId);
  if(current.length!==1 || current[0].taxable!==false || current[0].taxCents!==0 ||
    !integer(current[0].discountCents) || !integer(current[0].amountCents) ||
    current[0].amountCents+current[0].discountCents!==before*unit)
    throw new Error("Historical line amounts require review.");
  const grossCents=quantity*unit, discountCents=Math.round(current[0].discountCents*quantity/before);
  if(!integer(grossCents)||discountCents>grossCents) throw new Error("Invalid historical line.");
  return {inventoryItemId:id,bookingItemId:item.id,sourceAmendmentId:source.sourceId,
    taxLineId:source.taxLineId,beforeQuantity:before,quantity,unitPriceCents:unit,
    grossCents,discountCents,netCents:grossCents-discountCents};
}

export async function loadRemovalContext(db:SupabaseClient,businessId:string,bookingId:string) {
  const {data:booking,error}=await db.from("bookings").select("*").eq("business_id",businessId).eq("id",bookingId).maybeSingle();
  if(error||!booking||booking.status!=="confirmed") throw new Error("A confirmed booking is required.");
  const [bundle,items,revisions]=await Promise.all([
    db.from("booking_bundle_selections").select("*").eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle(),
    db.from("booking_items").select("id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents").eq("booking_id",bookingId),
    db.from("booking_amendment_revisions").select("amendment_id").eq("business_id",businessId).eq("booking_id",bookingId).eq("status","committed"),
  ]);
  if(bundle.error||items.error||revisions.error||!bundle.data||bundle.data.bundle_snapshot?.version===2)
    throw new Error("This booking requires a separate amendment review.");
  const ids=[...new Set((revisions.data??[]).map(x=>x.amendment_id))];
  const sources=ids.length?await db.from("booking_amendments").select("id,pricing_snapshot,proposal_payload")
    .eq("business_id",businessId).eq("booking_id",bookingId).in("id",ids):{data:[],error:null};
  if(sources.error) throw new Error("Amendment history is unavailable.");
  const eligible=(sources.data??[]).filter(x=>x.proposal_payload?.kind==="preserved_package_add");
  const taxLines=booking.tax_snapshot?.lines;
  if(!Array.isArray(taxLines)) throw new Error("Saved tax evidence is unavailable.");
  const context={direct:bundle.data.selection_snapshot?.direct??[],items:bundle.data.selection_snapshot?.items??[],
    taxLines,sources:eligible};
  return {booking,bundle:bundle.data,items:items.data??[],context};
}

export async function previewStandaloneRemoval(db:SupabaseClient,input:{
  businessId:string;bookingId:string;removals:RemovalChoice[];authorizationReason:string;
}) {
  const {businessId,bookingId,removals}=input;
  if(!input.authorizationReason.trim()||!removals.length||removals.length>50||
    new Set(removals.map(x=>x.bookingItemId)).size!==removals.length) throw new Error("Invalid removal request.");
  const {booking,bundle,items,context}=await loadRemovalContext(db,businessId,bookingId);
  const [job,ops,invoices,claims,attempts,payments,collections]=await Promise.all([
    db.from("jobs").select("status").eq("business_id",businessId).eq("id",booking.job_id).maybeSingle(),
    db.from("rental_operations").select("status").eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("invoices").select("id").eq("business_id",businessId).eq("job_id",booking.job_id).eq("is_deleted",false),
    db.from("p0_booking_checkout_claims").select("id").eq("business_id",businessId).eq("booking_id",bookingId).eq("status","active"),
    db.from("rental_deposit_checkout_attempts").select("id").eq("business_id",businessId).eq("booking_id",bookingId).is("retired_at",null),
    db.from("payments").select("status,provider_checkout_session_id").eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("completed_job_payment_operations").select("status").eq("business_id",businessId).eq("job_id",booking.job_id),
  ]);
  if([job,ops,invoices,claims,attempts,payments,collections].some(x=>x.error)||job.data?.status!=="scheduled"||
    ops.data?.some(x=>x.status!=="scheduled")||invoices.data?.length||claims.data?.length||attempts.data?.length||
    payments.data?.some(x=>["pending","processing","requires_action"].includes(x.status))||
    collections.data?.some(x=>["ready","provider_pending","quarantined"].includes(x.status))||
    booking.payment_reconciliation_status==="reconciliation_required"||
    (booking.stripe_checkout_session_id&&!payments.data?.some(x=>x.status==="succeeded"&&x.provider_checkout_session_id===booking.stripe_checkout_session_id)))
    throw new Error("Invoice, payment or operational state requires review.");
  const lines=removals.map(r=>{
    const item=items.find(x=>x.id===r.bookingItemId);
    if(!item) throw new Error("Rental item not found.");
    return planStandaloneRemoval({item,...context,quantity:r.quantity});
  });
  const original={subtotalCents:Number(booking.subtotal_cents),
    discountCents:Number((booking.assisted_pricing_snapshot?.rentalAmendmentCurrent??booking.assisted_pricing_snapshot)?.discountCents),
    taxCents:Number(booking.tax_cents),totalCents:Number(booking.total_cents),deliveryCents:Number(booking.delivery_fee_cents??0),
    paidCents:Number(booking.amount_paid_cents??0),refundedCents:Number(booking.refunded_cents??0)};
  if(!Object.values(original).every(integer)||original.refundedCents!==0||
    original.subtotalCents-original.discountCents+original.taxCents+original.deliveryCents!==original.totalCents)
    throw new Error("Historical totals require reconciliation.");
  const grossCents=lines.reduce((s,l)=>s+l.grossCents,0),discountCents=lines.reduce((s,l)=>s+l.discountCents,0);
  const totalCents=original.totalCents-grossCents+discountCents;
  if(totalCents<original.paidCents) throw new Error("This change would create an overpayment. Financial review is required.");
  const revised={subtotalCents:original.subtotalCents-grossCents,discountCents:original.discountCents-discountCents,
    taxCents:original.taxCents,totalCents,balanceDueCents:totalCents-original.paidCents};
  const revisedTaxLines=context.taxLines.flatMap(t=>{
    const line=lines.find(l=>l.taxLineId===t.id);
    if(!line)return [t];
    if(line.quantity===line.beforeQuantity)return [];
    return [{...t,amountCents:t.amountCents-line.netCents,discountCents:t.discountCents-line.discountCents}];
  });
  return {bookingId,baseRevision:booking.updated_at,original,plan:{lines,grossCents,discountCents},
    revised,revisedTaxLines,taxSnapshot:{...booking.tax_snapshot,lines:revisedTaxLines},
    authorizationReason:input.authorizationReason.trim()};
}
