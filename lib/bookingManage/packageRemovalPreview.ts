import {amendmentFinancialConsequences} from "./amendmentFinancialConsequences";
import {randomUUID} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {calculateBookingTax} from "../bookingTax.ts";
import {bookingTaxProvider} from "../bookingTaxProvider.ts";
import {bindTenantTaxLifecycle,loadTenantTaxEligibility} from "../taxLifecycle/accepted.ts";
import {previewPreservedPackageAmendment} from "./packageAmendmentPreview.ts";

type Row = Record<string, any>;
export type RemovalChoice = {bookingItemId: string; quantity: number};
const integer = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;

/** Require an independently priced standalone allocation and an unambiguous
 * saved tax line. Package allocations can differ from list price. */
export function planStandaloneRemoval(input: {
  item: Row; direct: Row[]; items: Row[]; taxLines: Row[]; sources: Row[]; quantity: number; allocations?: Row[];
}) {
  const {item,direct,items,taxLines,sources,quantity,allocations=[]} = input;
  const id = String(item.inventory_item_id), before = Number(item.quantity), unit = Number(item.unit_price_cents);
  const matches = direct.filter(x=>x.inventoryItemId===id && x.quantity===before && x.unitPriceCents===unit);
  const aggregate = items.filter(x=>x.inventoryItemId===id);
  if (!integer(before) || !integer(unit) || !Number.isSafeInteger(quantity) || quantity<1 || quantity>before ||
      matches.length!==1 || aggregate.length!==1 || aggregate[0].quantity<before)
    throw new Error("Package contents or ambiguous quantities require review.");
  const allocation=allocations.filter(a=>a.booking_item_id===item.id && a.quantity===before &&
    Number(a.allocated_rental_revenue_cents)===before*unit && Number(a.list_price_cents)===before*unit);
  if(allocation.length!==1)throw new Error("Package allocation requires review.");
  const candidates = sources.flatMap(source => {
    const itemTime=Date.parse(item.created_at),sourceTime=Date.parse(source.created_at);
    if(!Number.isFinite(itemTime)||!Number.isFinite(sourceTime)||itemTime<sourceTime)return [];
    const quote=source.pricing_snapshot?.addition??source.pricing_snapshot;
    const lines=quote?.plan?.lines??[], taxes=quote?.deltaTaxLines??[];
    if (!lines.some((l:Row)=>l.inventoryItemId===id && l.unitPriceCents===unit && l.quantity>=before)) return [];
    return taxes.filter((t:Row)=>String(t.id).endsWith(id) && taxLines.some(current=>current.id===t.id))
      .map((t:Row)=>({sourceId:source.id,taxLineId:t.id}));
  });
  // Original standalone checkout lines use the inventory UUID as their tax reference.
  const original = allocations.filter(a=>a.booking_item_id===item.id && a.quantity===before &&
    Number(a.allocated_rental_revenue_cents)===before*unit && Number(a.list_price_cents)===before*unit);
  const hasAddedProduct=sources.some(source=>{
    const quote=source.pricing_snapshot?.addition??source.pricing_snapshot;
    return (quote?.deltaTaxLines??[]).some((t:Row)=>String(t.id).endsWith(id));
  });
  if(!candidates.length && !hasAddedProduct && original.length===1 && taxLines.some(t=>t.id===id))
    candidates.push({sourceId:null as unknown as string,taxLineId:id});
  if(candidates.length!==1) throw new Error("Standalone pricing requires review.");
  const source=candidates[0], current=taxLines.filter(t=>t.id===source.taxLineId);
  if(current.length!==1 || typeof current[0].taxable!=="boolean" ||
    !integer(current[0].taxCents) || !integer(current[0].discountCents) || !integer(current[0].amountCents) ||
    current[0].amountCents+current[0].discountCents!==before*unit)
    throw new Error("Historical line amounts require review.");
  const grossCents=quantity*unit, discountCents=Math.round(current[0].discountCents*quantity/before);
  if(!integer(grossCents)||discountCents>grossCents) throw new Error("Invalid historical line.");
  const removedTaxCents=quantity===before?current[0].taxCents:0;
  return {inventoryItemId:id,bookingItemId:item.id,sourceAmendmentId:source.sourceId,
    taxLineId:source.taxLineId,beforeQuantity:before,quantity,unitPriceCents:unit,
    grossCents,discountCents,netCents:grossCents-discountCents,removedTaxCents};
}

/** Requote the remaining quantity through the canonical tax calculator.
 * A changed rate must never turn a reduction into an additional tax charge. */
export async function recalculateRemainingTax(input:{
  old:Row;grossCents:number;discountCents:number;settings:Parameters<typeof calculateBookingTax>[0]["settings"];
  exempt:boolean;provider:Parameters<typeof calculateBookingTax>[1];
}) {
  const {old,settings,provider}=input;
  const quote=await calculateBookingTax({lines:[{id:old.id,amountCents:input.grossCents,taxable:old.taxable,taxCode:old.taxCode}],
    discountCents:input.discountCents,delivery:{id:"delivery",amountCents:0,taxable:false},settings,
    exempt:input.exempt,depositPercent:0},provider);
  const line=quote.snapshot.lines[0];
  if(line.taxCents>old.taxCents)throw new Error("Historical tax requires review.");
  return {line,calculationId:quote.snapshot.calculationId,providerMetadata:quote.snapshot.providerMetadata};
}

export async function loadRemovalContext(db:SupabaseClient,businessId:string,bookingId:string) {
  const {data:booking,error}=await db.from("bookings").select("*").eq("business_id",businessId).eq("id",bookingId).maybeSingle();
  if(error||!booking||booking.status!=="confirmed") throw new Error("A confirmed booking is required.");
  const [bundle,items,revisions,allocations]=await Promise.all([
    db.from("booking_bundle_selections").select("*").eq("business_id",businessId).eq("booking_id",bookingId).maybeSingle(),
    db.from("booking_items").select("id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents,operator_selected,option_selections,created_at").eq("booking_id",bookingId),
    db.from("booking_amendment_revisions").select("amendment_id").eq("business_id",businessId).eq("booking_id",bookingId).eq("status","committed"),
    db.from("booking_bundle_item_allocations").select("*").eq("business_id",businessId).eq("booking_id",bookingId),
  ]);
  if(bundle.error||items.error||revisions.error||allocations.error||bundle.data?.bundle_snapshot?.version===2)
    throw new Error("This booking requires a separate amendment review.");
  const ids=[...new Set((revisions.data??[]).map(x=>x.amendment_id))];
  const sources=ids.length?await db.from("booking_amendments").select("id,pricing_snapshot,proposal_payload,created_at")
    .eq("business_id",businessId).eq("booking_id",bookingId).in("id",ids):{data:[],error:null};
  if(sources.error) throw new Error("Amendment history is unavailable.");
  const eligible=(sources.data??[]).filter(x=>["preserved_package_add","preserved_package_remove"].includes(x.proposal_payload?.kind));
  const taxLines=booking.tax_snapshot?.lines;
  if(!Array.isArray(taxLines)) throw new Error("Saved tax evidence is unavailable.");
  const standalone=items.data??[];
  const direct=bundle.data?(bundle.data.selection_snapshot?.direct??[]):standalone.map(x=>({inventoryItemId:x.inventory_item_id,
    quantity:x.quantity,unitPriceCents:x.unit_price_cents}));
  const aggregate=new Map<string,number>();
  for(const x of standalone)aggregate.set(x.inventory_item_id,(aggregate.get(x.inventory_item_id)??0)+x.quantity);
  const context={direct,items:bundle.data?.selection_snapshot?.items??[...aggregate].map(([inventoryItemId,quantity])=>({inventoryItemId,quantity})),
    taxLines,sources:eligible,allocations:bundle.data?(allocations.data??[]):standalone.map(x=>({booking_item_id:x.id,
      quantity:x.quantity,allocated_rental_revenue_cents:x.quantity*x.unit_price_cents,list_price_cents:x.quantity*x.unit_price_cents}))};
  return {booking,bundle:bundle.data,items:items.data??[],context};
}

export async function previewStandaloneRemoval(db:SupabaseClient,input:{
  businessId:string;bookingId:string;removals:RemovalChoice[];authorizationReason:string;
  additions?:Array<{inventoryItemId:string;quantity:number}>; discountBasisPoints?:number;
}) {
  const {businessId,bookingId,removals}=input;
  if(!input.authorizationReason.trim()||!removals.length||removals.length>50||
    new Set(removals.map(x=>x.bookingItemId)).size!==removals.length) throw new Error("Invalid removal request.");
  const {booking,bundle,items,context}=await loadRemovalContext(db,businessId,bookingId);
  const [job,ops,invoices,claims,attempts,payments,collections]=await Promise.all([
    db.from("jobs").select("status").eq("business_id",businessId).eq("id",booking.job_id).maybeSingle(),
    db.from("rental_operations").select("status").eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("invoices").select("*").eq("business_id",businessId).eq("job_id",booking.job_id).eq("is_deleted",false),
    db.from("p0_booking_checkout_claims").select("id").eq("business_id",businessId).eq("booking_id",bookingId).eq("status","active"),
    db.from("rental_deposit_checkout_attempts").select("id").eq("business_id",businessId).eq("booking_id",bookingId).is("retired_at",null),
    db.from("payments").select("status,provider_checkout_session_id").eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("completed_job_payment_operations").select("status").eq("business_id",businessId).eq("job_id",booking.job_id),
  ]);
  if([job,ops,invoices,claims,attempts,payments,collections].some(x=>x.error)||job.data?.status!=="scheduled"||
    ops.data?.some(x=>x.status!=="scheduled")||(invoices.data?.length??0)>1||
    invoices.data?.some(x=>x.status!=="draft"||x.currency!=="USD"||Number(x.amount_paid_cents)!==0||
      Number(x.amount_refunded_cents)!==0||x.grand_total_cents!==booking.total_cents||x.balance_due_cents!==booking.balance_due_cents||
      (x.document_discount_type??"none")!=="none")||claims.data?.length||attempts.data?.length||
    payments.data?.some(x=>["pending","processing","requires_action"].includes(x.status))||
    collections.data?.some(x=>["ready","provider_pending","quarantined"].includes(x.status))||
    booking.payment_reconciliation_status==="reconciliation_required"||
    (booking.stripe_checkout_session_id&&!payments.data?.some(x=>x.status==="succeeded"&&x.provider_checkout_session_id===booking.stripe_checkout_session_id)))
    throw new Error("Invoice, payment or operational state requires review.");
  const lines=removals.map(r=>{
    const item=items.find(x=>x.id===r.bookingItemId);
    if(item?.operator_selected||item?.option_selections?.length)throw new Error("Operator or option changes require review.");
    if(!item) throw new Error("Rental item not found.");
    return planStandaloneRemoval({item,...context,quantity:r.quantity});
  });
  const original={subtotalCents:Number(booking.subtotal_cents),
    discountCents:Number((booking.assisted_pricing_snapshot?.rentalAmendmentCurrent??booking.assisted_pricing_snapshot)?.discountCents??booking.discount_cents),
    taxCents:Number(booking.tax_cents),totalCents:Number(booking.total_cents),deliveryCents:Number(booking.delivery_fee_cents??0),
    paidCents:Number(booking.amount_paid_cents??0),refundedCents:Number(booking.refunded_cents??0)};
  if(!Object.values(original).every(integer)||original.refundedCents!==0||
    original.subtotalCents-original.discountCents+original.taxCents+original.deliveryCents!==original.totalCents)
    throw new Error("Historical totals require reconciliation.");
  const settings=booking.tax_snapshot?.settings;
  if(!settings||settings.displayMode!=="exclusive"||!["manual","automatic"].includes(settings.calculationMethod))
    throw new Error("Historical tax settings require review.");
  const grossCents=lines.reduce((s,l)=>s+l.grossCents,0),discountCents=lines.reduce((s,l)=>s+l.discountCents,0);
  const revisedTaxLines=[...context.taxLines];
  let removedTaxCents=0;
  for(const line of lines){
    const index=revisedTaxLines.findIndex(t=>t.id===line.taxLineId), old=revisedTaxLines[index];
    if(!old)throw new Error("Historical tax line is unavailable.");
    if(line.quantity===line.beforeQuantity){
      line.removedTaxCents=old.taxCents;
      revisedTaxLines.splice(index,1);
    }else{
      const gross=(line.beforeQuantity-line.quantity)*line.unitPriceCents;
      const discount=old.discountCents-line.discountCents;
      let provider:ReturnType<typeof bookingTaxProvider>=async()=>{throw new Error("Automatic tax is unavailable.");};
      if(old.taxable&&settings.taxEnabled&&settings.calculationMethod==="automatic"&&!booking.tax_snapshot.customerExempt){
        const {data:account,error}=await db.from("business_payment_accounts").select("provider_account_id")
          .eq("business_id",businessId).eq("provider","stripe").maybeSingle();
        if(error||!account?.provider_account_id)throw new Error("Tax account is unavailable.");
        provider=bookingTaxProvider(account.provider_account_id,{line1:String(booking.delivery_address??""),
          city:String(booking.delivery_city??""),state:String(booking.delivery_state??""),
          postal_code:String(booking.delivery_zip??""),country:"US"},"exclusive");
      }
      const remaining=await recalculateRemainingTax({old,grossCents:gross,discountCents:discount,
        settings,exempt:Boolean(booking.tax_snapshot.customerExempt),provider});
      if(remaining.line.amountCents!==old.amountCents-line.netCents)
        throw new Error("Historical tax requires review.");
      line.removedTaxCents=old.taxCents-remaining.line.taxCents;
      revisedTaxLines[index]={...old,...remaining.line,calculationEvidence:remaining.calculationId,
        providerMetadata:remaining.providerMetadata};
    }
    removedTaxCents+=line.removedTaxCents;
  }
  const totalCents=original.totalCents-grossCents+discountCents-removedTaxCents;
  const revised={subtotalCents:original.subtotalCents-grossCents,discountCents:original.discountCents-discountCents,
    taxCents:original.taxCents-removedTaxCents,totalCents,balanceDueCents:Math.max(0,totalCents-original.paidCents)};
  let addition:Awaited<ReturnType<typeof previewPreservedPackageAmendment>>|null=null;
  if(input.additions?.length){
    if(!Number.isSafeInteger(input.discountBasisPoints))throw new Error("Discount authorization required.");
    addition=await previewPreservedPackageAmendment(db,{businessId,bookingId,additions:input.additions,
      authorizedDiscountBasisPoints:input.discountBasisPoints!,authorizationReference:input.authorizationReason});
    if(addition.baseRevision!==booking.updated_at)throw new Error("Booking changed; refresh the preview.");
    if(booking.tax_snapshot.taxLifecycle && addition.revised.additionalTaxCents>0)
      throw new Error("Recognized tax lifecycle changes require financial review.");
    revised.subtotalCents+=addition.plan.grossCents;
    revised.discountCents+=addition.plan.discountCents;
    revised.taxCents+=addition.revised.additionalTaxCents;
    revised.totalCents+=addition.plan.netCents+addition.revised.additionalTaxCents;
    revised.balanceDueCents=revised.totalCents-original.paidCents+original.refundedCents;
    revisedTaxLines.push(...addition.deltaTaxLines);
  }
  // Assess the combined replacement. A temporary removal can be below the
  // amount collected even when the final replacement has no overpayment.
  const consequences=amendmentFinancialConsequences({originalTotalCents:original.totalCents,
    newTotalCents:revised.totalCents,amountPaidCents:original.paidCents,refundedCents:original.refundedCents});
  if(consequences.eligibleRefundCents>0||revised.totalCents<consequences.netCollectedCents)
    throw new Error("This change would create an overpayment. Financial review is required.");
  revised.balanceDueCents=consequences.revisedUnpaidCents;
  let taxSnapshot={...booking.tax_snapshot,...(addition?{
    version:2,calculatedAt:addition.taxSnapshot.calculatedAt,calculationId:addition.taxSnapshot.calculationId,
    providerMetadata:addition.taxSnapshot.providerMetadata}:{}),lines:revisedTaxLines};
  // A calculation is not a posted tax transaction. Before recognition, replace
  // the future recognition evidence with one full, reconciled Stripe quote.
  if(booking.tax_snapshot.taxLifecycle && lines.some(line=>{
    const old=context.taxLines.find(t=>t.id===line.taxLineId);
    return old?.taxable===true && old.amountCents>0;
  })) {
    const previous=booking.tax_snapshot.taxLifecycle;
    const [jobs,revisions,scope]=await Promise.all([
      db.from("stripe_tax_lifecycle_jobs").select("id").eq("business_id",businessId).eq("booking_id",bookingId),
      db.from("booking_amendment_revisions").select("id").eq("business_id",businessId).eq("booking_id",bookingId).eq("status","committed"),
      loadTenantTaxEligibility(db,businessId)
    ]);
    if(jobs.error||revisions.error||jobs.data?.length||previous.recognition!=="final_payment"||!scope||
      scope.activationId!==previous.activationId||scope.connectedAccountId!==previous.connectedAccountId||
      settings.calculationMethod!=="automatic"||booking.tax_snapshot.customerExempt)
      throw new Error("Recognized or uncertain tax transactions require financial review.");
    const taxable=revisedTaxLines.filter(t=>t.taxable===true&&t.amountCents>0);
    if(!taxable.length||new Set(taxable.map(t=>t.id)).size!==taxable.length)
      throw new Error("Remaining tax evidence requires review.");
    const provider=bookingTaxProvider(scope.connectedAccountId,{line1:String(booking.delivery_address??""),
      city:String(booking.delivery_city??""),state:String(booking.delivery_state??""),
      postal_code:String(booking.delivery_zip??""),country:"US"},"exclusive");
    const quote=await provider(taxable.map(t=>({id:t.id,amountCents:t.amountCents,taxable:true,taxCode:t.taxCode})));
    if(quote.lines.length!==taxable.length||taxable.some(t=>quote.lines.filter(l=>l.id===t.id&&l.taxCents===t.taxCents).length!==1))
      throw new Error("Current tax differs from saved line tax; financial review is required.");
    const updatedLines=revisedTaxLines.map(t=>{
      const match=quote.lines.find(l=>l.id===t.id);
      return match?{...t,providerDetails:match.metadata}:t;
    });
    const bound=bindTenantTaxLifecycle({calculationId:quote.calculationId,providerMetadata:quote.metadata,
      settings,lines:updatedLines.map(t=>({...t,providerDetails:taxable.some(x=>x.id===t.id)?t.providerDetails:null}))},scope);
    if(!bound.taxLifecycle)throw new Error("Revised tax recognition evidence is unavailable.");
    taxSnapshot={...taxSnapshot,calculationId:quote.calculationId,providerMetadata:quote.metadata,
      taxLifecycleOriginal:booking.tax_snapshot.taxLifecycleOriginal??previous,
      taxLifecycle:bound.taxLifecycle,taxLifecycleAmendment:null,taxLifecycleRebase:{version:1,key:randomUUID(),incorporatedRevisionIds:(revisions.data??[]).map(r=>r.id).sort()},lines:updatedLines};
    revisedTaxLines.splice(0,revisedTaxLines.length,...updatedLines);
  }
  return {bookingId,baseRevision:booking.updated_at,original,plan:{lines,grossCents,discountCents,removedTaxCents},
    revised,revisedTaxLines,taxSnapshot,addition,authorizationReason:input.authorizationReason.trim()};
}
