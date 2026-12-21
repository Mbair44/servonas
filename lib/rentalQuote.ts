import { calculateBookingTax, type BookingTaxProvider } from "./bookingTax.ts";
import { calculateDiscount, type DiscountEvaluation, type DiscountRule } from "./discounts.ts";
import type { BusinessTaxSettings } from "./financial/tax.ts";
import { quoteSetupServiceSelection, setupServiceSelectionSnapshot, type SetupServiceRule } from "./rentalSetupService.ts";
import {resolveStripeTaxClassification,resolveCatalogAddonTaxClassification} from "./stripeTaxCodes.ts";

export type RentalQuoteCatalogItem = { id: string; businessId: string; name: string; category?: string | null; dailyPriceCents: number; stockQuantity: number; allowQuantity: boolean; active: boolean; taxable: boolean; taxCode?: string | null };
export type RentalQuoteAddon = { id: string; businessId: string; name: string; unitPriceCents: number; active: boolean; taxable: boolean; taxCode?: string | null };
export type RentalQuoteLine = { inventoryItemId: string; quantity: number; authorizedUnitPriceCents?: number; authorizedAmountCents?: number };
export type RentalQuoteAddonLine = { addonId: string; quantity: number };

/**
 * Server-only financial calculation for a previously tenant-scoped catalog.
 * Staff overrides are deliberately explicit: callers must establish authority
 * before passing them, and customer/mobile callers must never set them.
 */
export async function quoteRental(input: {
  businessId: string; items: RentalQuoteCatalogItem[]; lines: RentalQuoteLine[]; addons?: RentalQuoteAddon[]; addonLines?: RentalQuoteAddonLine[];
  authorizedLineAmounts?: Map<string,number>;
  discount?: DiscountRule | null; validatedDiscount?: Extract<DiscountEvaluation,{ok:true}> | null; discountEligibleItemIds?: Set<string>; delivery: { feeCents: number; taxable: boolean; taxCode?: string | null };
  tax: BusinessTaxSettings; depositPercent: number; customerTaxExempt?: boolean; automaticTaxProvider?: BookingTaxProvider;
  staffPricingOverrideAuthorized?: boolean;
   addonDefaultTaxCode?:string|null;
   deliveryDefaultTaxCode?:string|null;
  serviceDefaultTaxCode?:string|null;
  setup?: { rule?: SetupServiceRule; selectedProductIds?: readonly string[];taxable?:boolean|null;taxCode?:string|null;businessDefaultTaxCode?:string|null };
}) {
  const cents = (value: number, label: string) => { if (!Number.isSafeInteger(value) || value < 0 || value > 2_147_483_647) throw new Error(`Invalid ${label}.`); return value; };
  if (!input.lines.length) throw new Error("Choose at least one rental.");
  const catalog = new Map(input.items.filter(item => item.businessId === input.businessId && item.active).map(item => [item.id, item]));
  const merged = new Map<string, RentalQuoteLine>();
  for (const line of input.lines) {
    const item = catalog.get(line.inventoryItemId); if (!item) throw new Error("A selected rental is no longer available.");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new Error(`Invalid quantity for ${item.name}.`);
    const previous = merged.get(item.id); const quantity = (previous?.quantity ?? 0) + line.quantity;
    if (quantity > (item.allowQuantity ? item.stockQuantity : Math.min(1, item.stockQuantity))) throw new Error(`The selected quantity of ${item.name} is unavailable.`);
    if (line.authorizedUnitPriceCents !== undefined && !input.staffPricingOverrideAuthorized) throw new Error("A staff pricing override is not authorized.");
    if (previous && previous.authorizedUnitPriceCents !== line.authorizedUnitPriceCents) throw new Error(`Use one unit price for ${item.name}.`);
    merged.set(item.id, { inventoryItemId: item.id, quantity, authorizedUnitPriceCents: line.authorizedUnitPriceCents });
  }
  const itemLines = [...merged.values()].map(line => { const item = catalog.get(line.inventoryItemId)!; const unitPriceCents = cents(line.authorizedUnitPriceCents ?? item.dailyPriceCents, "rental price"); const amountCents=cents(input.authorizedLineAmounts?.get(item.id)??unitPriceCents*line.quantity,"rental line amount");return { id: item.id, name: item.name, quantity: line.quantity, unitPriceCents, amountCents, taxable: item.taxable, taxCode: item.taxCode ?? null }; });
  const addonCatalog = new Map((input.addons ?? []).filter(addon => addon.businessId === input.businessId && addon.active).map(addon => [addon.id, addon]));
  const addonLines = (input.addonLines ?? []).map(line => { const addon = addonCatalog.get(line.addonId); if (!addon || !Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new Error("A selected add-on is unavailable."); const unitPriceCents = cents(addon.unitPriceCents, "add-on price"); return { id: `addon:${addon.id}`, name: addon.name, quantity: line.quantity, unitPriceCents, amountCents: unitPriceCents * line.quantity, taxable: addon.taxable, taxCode: addon.taxCode ?? null }; });
  const deliveryClassification=resolveStripeTaxClassification({component:"Delivery",taxable:input.delivery.taxable,defaultTaxable:input.tax.defaultInvoiceItemTaxable,itemTaxCode:input.delivery.taxCode,deliveryDefaultTaxCode:input.deliveryDefaultTaxCode,automaticTax:input.tax.taxEnabled&&input.tax.calculationMethod==="automatic"&&!input.customerTaxExempt&&input.delivery.feeCents>0});
  const delivery = { feeCents: cents(input.delivery.feeCents, "delivery fee"), taxable: deliveryClassification.taxable, taxCode: deliveryClassification.taxCode };
  const discountResult = input.validatedDiscount ?? (input.discount ? calculateDiscount(input.discount, itemLines.map(line => ({ id: line.id, quantity: line.quantity, unitPriceCents: line.unitPriceCents })), input.discountEligibleItemIds ?? new Set(itemLines.map(line => line.id)), new Date(), {}, delivery.feeCents) : null);
  if (discountResult && !discountResult.ok && discountResult.reason !== "below_minimum") throw new Error(discountResult.error);
  const setupQuote=quoteSetupServiceSelection(input.setup?.rule,{selectedProductIds:input.setup?.selectedProductIds??[],equipment:[...merged.values()].map(line=>{const item=catalog.get(line.inventoryItemId)!;return {inventoryItemId:item.id,category:item.category??"",quantity:line.quantity};})});
  const automaticTax=input.tax.taxEnabled&&input.tax.calculationMethod==="automatic"&&!input.customerTaxExempt;
  const setupClassification=setupQuote.selected?resolveStripeTaxClassification({component:"Setup and teardown",taxable:input.setup?.taxable,defaultTaxable:input.tax.defaultInvoiceItemTaxable,serviceTaxCode:input.setup?.taxCode,serviceDefaultTaxCode:input.serviceDefaultTaxCode,automaticTax,requireServiceCode:true}):null;
  const setupLines=setupQuote.selected&&setupClassification?[...setupQuote.selectedProducts.map(product=>({id:`rental_setup_service:product:${product.inventoryItemId}`,name:`${setupQuote.serviceId} · ${product.inventoryItemId}`,quantity:product.quantity,unitPriceCents:product.unitRateCents,amountCents:product.quantity*product.unitRateCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:true})),...(setupQuote.minimumChargeAdjustmentCents?[{id:"rental_setup_service:minimum",name:"Setup minimum adjustment",quantity:1,unitPriceCents:setupQuote.minimumChargeAdjustmentCents,amountCents:setupQuote.minimumChargeAdjustmentCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:true}]:[])]:[];
  const discountCents = discountResult?.ok ? discountResult.discountCents : 0;
  const orderDiscount = discountResult?.ok && discountResult.snapshot.appliesTo === "order";
  const classifiedAddonLines=addonLines.map(line=>{const addon=addonCatalog.get(line.id.slice("addon:".length))!;const classification=resolveCatalogAddonTaxClassification({name:addon.name,taxable:addon.taxable,taxCode:addon.taxCode,defaultAddonTaxCode:input.addonDefaultTaxCode,automaticTax});return {...line,...classification};});
  const tax = await calculateBookingTax({ lines: [...itemLines.map(line => ({...line, discountEligible: orderDiscount || input.discountEligibleItemIds?.has(line.id) !== false})), ...classifiedAddonLines.map(line => ({ ...line, discountEligible: false })), ...setupLines], discountCents, discountIncludesDelivery: orderDiscount, delivery: { id: "delivery", amountCents: delivery.feeCents, taxable: delivery.taxable, taxCode: delivery.taxCode, discountEligible: orderDiscount }, settings: input.tax, exempt: input.customerTaxExempt === true, depositPercent: input.depositPercent }, input.automaticTaxProvider ?? (async () => { throw new Error("Automatic tax requires an authoritative tax provider."); }));
  if(setupQuote.selected)Object.assign(tax.snapshot,{setupService:setupServiceSelectionSnapshot(input.setup!.rule!,setupQuote)});
  const setupAcceptedLines=tax.snapshot.lines.filter(line=>line.id.startsWith("rental_setup_service:"));
  const setupPrincipalCents=setupAcceptedLines.reduce((sum,line)=>sum+line.amountCents,0),setupTaxCents=setupAcceptedLines.reduce((sum,line)=>sum+line.taxCents,0);
  const depositCents=input.depositPercent>=100?tax.totalCents:Math.round(Math.max(0,tax.totalCents-tax.taxCents-setupPrincipalCents+(input.tax.displayMode==="inclusive"?setupTaxCents:0))*Math.max(0,Math.min(100,input.depositPercent))/100);
  return { lines: itemLines, addons: addonLines, setupService:setupQuote, subtotalCents: tax.subtotalCents, discountCents, deliveryFeeCents: tax.deliveryFeeCents, taxCents: tax.taxCents, taxableSubtotalCents: tax.taxableSubtotalCents, totalCents: tax.totalCents, depositCents, balanceDueCents: tax.totalCents-depositCents, discount: discountResult?.ok ? discountResult.snapshot : null, taxSnapshot: tax.snapshot };
}
