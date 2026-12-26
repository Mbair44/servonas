import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { resolveRentalItemPrices, rentalPricingDate } from "../rentalDatePricing.ts";
import { bookingTaxProvider } from "../bookingTaxProvider.ts";
import { calculateBookingTax } from "../bookingTax.ts";
import { resolveStripeTaxClassification } from "../stripeTaxCodes.ts";
import { bindTenantTaxLifecycle, loadTenantTaxEligibility } from "../taxLifecycle/accepted.ts";
import { planPackageAmendment, finalizePackageAmendment } from "./packageAmendmentPlan.ts";

type Request = {
  businessId: string; bookingId: string;
  additions: Array<{ inventoryItemId: string; quantity: number }>;
  authorizedDiscountBasisPoints: number; authorizationReference: string;
  smartOffer?: {inventoryItemId:string;originalPriceCents:number;unitPriceCents:number};
};

/** Read-only server preview. The caller must authenticate an owner/admin before
 * invoking this service. A preview is never sufficient authority to write.
 * This deliberately excludes mixed checkout, setup changes and custody changes.
 */
export async function previewPreservedPackageAmendment(db: SupabaseClient, input: Request) {
  const { businessId, bookingId } = input;
  const { data: booking, error } = await db.from("bookings").select("*")
    .eq("business_id", businessId).eq("id", bookingId).maybeSingle();
  if (error || !booking || booking.status !== "confirmed") throw new Error("A confirmed booking is required.");
  const [bundleResult, mixedResult, jobResult, settingsResult, billingResult] = await Promise.all([
    db.from("booking_bundle_selections").select("*").eq("business_id", businessId).eq("booking_id", bookingId).maybeSingle(),
    db.from("mixed_checkout_payment_state").select("booking_id").eq("business_id", businessId).eq("booking_id", bookingId).maybeSingle(),
    db.from("jobs").select("id,status").eq("business_id", businessId).eq("id", booking.job_id).maybeSingle(),
    db.from("booking_settings").select("*").eq("business_id", businessId).maybeSingle(),
    db.from("business_billing_settings").select("default_stripe_tax_code").eq("business_id", businessId).maybeSingle(),
  ]);
  if ([bundleResult,mixedResult,jobResult,settingsResult,billingResult].some(x=>x.error))
    throw new Error("Booking configuration could not be verified.");
  const bundle = bundleResult.data, job = jobResult.data, settings = settingsResult.data;
  if (mixedResult.data || bundle?.bundle_snapshot?.version === 2 || !job || job.status !== "scheduled" || !settings)
    throw new Error("Only supported bookings before dispatch can be amended.");
  const accepted = booking.assisted_pricing_snapshot?.rentalAmendmentCurrent ?? booking.assisted_pricing_snapshot ??
    (!bundle?{subtotalCents:booking.subtotal_cents,discountCents:booking.discount_cents,totalCents:booking.total_cents}:null),
    tax = booking.tax_snapshot;
  if (!accepted || !tax?.settings || !Array.isArray(tax.lines) || tax.settings.displayMode !== "exclusive" ||
      accepted.subtotalCents !== booking.subtotal_cents || accepted.totalCents !== booking.total_cents ||
      (bundle && bundle.rental_subtotal_cents !== booking.subtotal_cents))
    throw new Error("The accepted package financial snapshot requires review.");
  if (booking.discount_code || tax.setupService?.selected || booking.assisted_pricing_snapshot?.setupService?.selected)
    throw new Error("Promotion or setup changes require a separate review.");
  if (tax.taxLifecycle && tax.taxLifecycle.recognition !== "final_payment")
    throw new Error("The saved tax recognition policy requires review.");
  const [operations, invoices, claims, attempts, payments, collections] = await Promise.all([
    db.from("rental_operations").select("status").eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("invoices").select("id,status,amount_paid_cents,amount_refunded_cents").eq("business_id",businessId).eq("job_id",booking.job_id).eq("is_deleted",false).neq("status","void"),
    db.from("p0_booking_checkout_claims").select("id").eq("business_id",businessId).eq("booking_id",bookingId).eq("status","active"),
    db.from("rental_deposit_checkout_attempts").select("id").eq("business_id",businessId).eq("booking_id",bookingId).is("retired_at",null),
    db.from("payments").select("status,provider_checkout_session_id").eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("completed_job_payment_operations").select("status").eq("business_id",businessId).eq("job_id",booking.job_id)
  ]);
  if ([operations,invoices,claims,attempts,payments,collections].some(x=>x.error) ||
      operations.data?.some(x=>x.status!=="scheduled") || (invoices.data?.length??0)>1 ||
      invoices.data?.some(x=>x.status!=="draft" || Number(x.amount_paid_cents)!==0 || Number(x.amount_refunded_cents)!==0 ||
        Number(booking.amount_paid_cents)!==0) || claims.data?.length || attempts.data?.length ||
      payments.data?.some(x=>["pending","processing","requires_action"].includes(x.status)) ||
      collections.data?.some(x=>["ready","provider_pending","quarantined"].includes(x.status)) ||
      booking.payment_reconciliation_status==="reconciliation_required" ||
      (booking.stripe_checkout_session_id && !payments.data?.some(x=>x.status==="succeeded" && x.provider_checkout_session_id===booking.stripe_checkout_session_id)))
    throw new Error("Operations, invoice or payment state requires reconciliation.");
  const saved = { subtotalCents: Number(booking.subtotal_cents), discountCents: Number(accepted.discountCents),
    taxCents: Number(booking.tax_cents), totalCents: Number(booking.total_cents),
    deliveryCents: Number(booking.delivery_fee_cents ?? 0), paidCents: Number(booking.amount_paid_cents ?? 0),
    refundedCents: Number(booking.refunded_cents ?? 0) };
  const start = new Date(booking.rental_starts_at), end = new Date(booking.rental_ends_at);
  if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf()) || end <= start) throw new Error("Invalid rental dates.");
  const zone = settings.timezone ?? "America/Phoenix";
  const date = (d: Date) => {
    const parts = new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d);
    const p = new Map(parts.map(x=>[x.type,x.value]));
    return rentalPricingDate(`${p.get("year")}-${p.get("month")}-${p.get("day")}`,zone);
  };
  const ids = input.additions.map(x=>x.inventoryItemId);
  if (!ids.length || new Set(ids).size !== ids.length) throw new Error("Select distinct products.");
  const prices = await resolveRentalItemPrices(db,{businessId,rentalItemIds:ids,rentalDate:date(start),rentalEndDate:date(end)});
  const {data:existingItems,error:existingError}=await db.from("booking_items")
    .select("inventory_item_id,quantity").eq("booking_id",bookingId).in("inventory_item_id",ids);
  if(existingError)throw new Error("Existing quantities could not be verified.");
  for(const addition of input.additions){
    const existingQuantity=(existingItems??[]).filter(x=>x.inventory_item_id===addition.inventoryItemId)
      .reduce((sum,x)=>sum+Number(x.quantity),0);
    if(!prices.get(addition.inventoryItemId)!.item.allow_quantity && existingQuantity+addition.quantity>1)
      throw new Error("This product permits only one unit per booking.");
  }
  const profiles=await db.from("rental_power_profiles").select("inventory_item_id,state").eq("business_id",businessId).in("inventory_item_id",ids);
  if(profiles.error) throw new Error("Electrical configuration could not be verified.");
  for (const id of ids) if ((profiles.data?.find(p=>p.inventory_item_id===id)?.state ??
    (prices.get(id)!.item.power_outlets_required===0?"nonpowered":"unknown")) !== "nonpowered")
    throw new Error("Powered equipment requires an electrical review.");
  const referencePrefix = `rental_amendment:${randomUUID()}:`;
  const settingKeys = ["timezone","buffer_minutes","standard_rental_hours","allow_multi_day_rentals",
    "additional_day_pricing_type","additional_day_discount_percent","additional_day_flat_rate_cents","max_rental_days",
    "allow_extended_rental","additional_hour_price_cents","overnight_available","overnight_price_cents"];
  const itemKeys = ["standard_rental_hours_override","allow_multi_day_override","additional_day_pricing_type_override",
    "additional_day_discount_percent_override","additional_day_flat_rate_cents_override","max_rental_days_override",
    "category_id","tax_code","is_taxable","power_outlets_required","allow_quantity"];
  const pick = (row: Record<string,unknown>,keys: string[]) => Object.fromEntries(keys.map(key=>[key,row[key]??null]));
  const priceEvidence = {settings:pick(settings,settingKeys),items:ids.map(id=>({
    id,datePrice:prices.get(id)!.datePricingSnapshot,configuration:pick(prices.get(id)!.item,itemKeys)
  }))};
  // Only the server-side Smart Upsell adapter supplies this offer. The
  // commit contract independently checks the stored offer under lock.
  if(input.smartOffer){
    const offer=input.smartOffer, price=prices.get(offer.inventoryItemId);
    if(ids.length!==1||input.additions[0].quantity!==1||ids[0]!==offer.inventoryItemId||
      !price||price.finalRentalPriceCents!==offer.originalPriceCents||
      !Number.isSafeInteger(offer.unitPriceCents)||offer.unitPriceCents<0||offer.unitPriceCents>offer.originalPriceCents)
      throw new Error("The Smart Upsell catalog price changed.");
  }
  const plan = planPackageAmendment({saved,discount:{basisPoints:input.authorizedDiscountBasisPoints,
    authorization:input.authorizationReference},additions:input.additions.map(x=>({
      ...x,unitPriceCents:input.smartOffer?.unitPriceCents??prices.get(x.inventoryItemId)!.finalRentalPriceCents
    }))});
  // Validate the full booking's physical demand, including its package and
  // existing standalone reservations. Shared resource locks are held only for
  // this preview RPC; commit must repeat the check in its own transaction.
  const [requirements, reservations, options] = await Promise.all([
    db.from("rental_listing_inventory_requirements").select("listing_inventory_item_id,resource_inventory_item_id,quantity_required")
      .eq("business_id",businessId).in("listing_inventory_item_id",ids),
    db.from("booking_inventory_reservations").select("resource_inventory_item_id,quantity")
      .eq("business_id",businessId).eq("booking_id",bookingId),
    db.from("inventory_item_booking_options").select("inventory_item_id").eq("business_id",businessId).in("inventory_item_id",ids).eq("required",true),
  ]);
  if (requirements.error || reservations.error || options.error || options.data?.length)
    throw new Error("Inventory configuration requires review.");
  const demand = new Map<string,number>();
  for (const row of reservations.data ?? []) demand.set(row.resource_inventory_item_id,(demand.get(row.resource_inventory_item_id)??0)+Number(row.quantity));
  for (const line of plan.lines) {
    const rows = (requirements.data??[]).filter(r=>r.listing_inventory_item_id===line.inventoryItemId);
    if (!rows.length) throw new Error("Included inventory is not configured.");
    for (const row of rows) demand.set(row.resource_inventory_item_id,(demand.get(row.resource_inventory_item_id)??0)+Number(row.quantity_required)*line.quantity);
  }
  for (const [resource, quantity] of [...demand].sort(([a],[b])=>a.localeCompare(b))) {
    const check = await db.rpc("assert_rental_resource_available_except",{p_business:businessId,p_resource:resource,
      p_quantity:quantity,p_start:start.toISOString(),p_end:end.toISOString(),p_buffer:settings.buffer_minutes??60,p_exclude_booking:bookingId});
    if(check.error) throw new Error("Inventory is no longer available for these dates.");
  }
  const categories = [...new Set(ids.map(id=>prices.get(id)!.item.category_id).filter(Boolean))] as string[];
  const categoryResult = categories.length ? await db.from("rental_inventory_categories").select("id,tax_code")
    .eq("business_id",businessId).in("id",categories) : {data:[],error:null};
  if(categoryResult.error) throw new Error("Tax classification could not be verified.");
  const taxSettings = tax.settings;
  if(typeof taxSettings.taxEnabled!=="boolean" || !["manual","automatic"].includes(taxSettings.calculationMethod))
    throw new Error("Saved tax settings require review.");
  const taxLines = plan.lines.map(line=>{
    const item = prices.get(line.inventoryItemId)!.item;
    const classification = resolveStripeTaxClassification({component:item.name,
      taxable:item.is_taxable,defaultTaxable:taxSettings.defaultInvoiceItemTaxable,
      itemTaxCode:item.tax_code,categoryTaxCode:categoryResult.data?.find(c=>c.id===item.category_id)?.tax_code,
      businessDefaultTaxCode:billingResult.data?.default_stripe_tax_code,
      automaticTax:taxSettings.taxEnabled && taxSettings.calculationMethod==="automatic" && !tax.customerExempt});
    return {id:referencePrefix+line.inventoryItemId,amountCents:line.grossCents,taxable:classification.taxable,taxCode:classification.taxCode};
  });
  let connectedAccountId: string|null = null;
  let provider: ReturnType<typeof bookingTaxProvider> = async () => { throw new Error("Automatic tax is unavailable."); };
  if(taxSettings.taxEnabled && !tax.customerExempt && taxSettings.calculationMethod==="automatic" && taxLines.some(l=>l.taxable && l.amountCents>0)) {
    const account = await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",businessId).eq("provider","stripe").maybeSingle();
    if(account.error) throw new Error("Tax account could not be verified.");
    connectedAccountId=account.data?.provider_account_id??null;
    provider = bookingTaxProvider(connectedAccountId,{line1:String(booking.delivery_address??""),
      city:String(booking.delivery_city??""),state:String(booking.delivery_state??""),postal_code:String(booking.delivery_zip??""),country:"US"},"exclusive");
  }
  const quote = await calculateBookingTax({lines:taxLines,discountCents:plan.discountCents,
    delivery:{id:"delivery",amountCents:0,taxable:false},settings:taxSettings,
    exempt:Boolean(tax.customerExempt),depositPercent:0},provider);
  const calculated = quote.snapshot.lines.filter(line=>line.id!=="delivery");
  const revised = finalizePackageAmendment({saved,plan,taxLines:calculated.map(l=>({id:l.id.slice(referencePrefix.length),taxCents:l.taxCents}))});
  const deltaLines = calculated;
  let taxLifecycleAmendment: unknown;
  if(tax.taxLifecycle?.recognition==="final_payment") {
    const scope = await loadTenantTaxEligibility(db,businessId);
    if(!scope || scope.activationId!==tax.taxLifecycle.activationId) throw new Error("Tax recognition requires review.");
    taxLifecycleAmendment = (bindTenantTaxLifecycle({calculationId:quote.snapshot.calculationId,
      providerMetadata:quote.snapshot.providerMetadata,settings:taxSettings,lines:deltaLines},scope) as {taxLifecycle?:unknown}).taxLifecycle;
    if(revised.additionalTaxCents>0 && !taxLifecycleAmendment) throw new Error("Tax recognition evidence is unavailable.");
  }
  return {bookingId,baseRevision:booking.updated_at,original:saved,plan,revised,priceEvidence,
    taxEvidence:{defaultCode:billingResult.data?.default_stripe_tax_code??null,connectedAccountId,
      categories:(categoryResult.data??[]).map(c=>({id:c.id,taxCode:c.tax_code??null})).sort((a,b)=>a.id.localeCompare(b.id))},
    deltaTaxLines:deltaLines,
    taxSnapshot:{...tax,taxLifecycleAmendment:taxLifecycleAmendment??null,version:2,calculatedAt:new Date().toISOString(),
      calculationId:quote.snapshot.calculationId,providerMetadata:quote.snapshot.providerMetadata,
      lines:[...tax.lines,...deltaLines],...(taxLifecycleAmendment?{taxLifecycleAmendment}:{})},
    inventoryDemand:[...demand].sort(([a],[b])=>a.localeCompare(b)).map(([resourceInventoryItemId,quantity])=>({resourceInventoryItemId,quantity})),
    requiresCommitRevalidation:true};
}
