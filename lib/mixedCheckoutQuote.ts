import type {CheckoutTiming} from "./checkoutTiming";
import type {SupabaseClient} from "@supabase/supabase-js";
import {loadPublicRentalPackages} from "./publicRentalPackages";
import {mixedCartEquipment,mixedCartSetupEquipment,parseRentalSelections,mixedResourceShortfalls} from "./mixedRentalCart";
import {packagePreviewSchedule} from "./packageAvailability";
import {previewMobileRentalAvailability} from "./mobileRentalPreview";
import {resolveRentalItemPrices} from "./rentalDatePricing";
import {eligibleCustomerAddons} from "./customerAddonEligibility";
import {validateRentalPromo} from "./discounts";
import {loadPromotionEligibility} from "./promotionEligibility";
import {quoteBusinessDeliveryReadOnly} from "./deliveryQuote";
import type {VerifiedGoogleAddress} from "./googleAddress";
import {bookingTaxProvider} from "./bookingTaxProvider";
import type {BookingTaxProvider,BookingTaxLine} from "./bookingTax";
import {calculateMixedCheckoutFinance,mixedCheckoutPaymentAllocation,mixedPackageTaxLines} from "./mixedCheckoutFinance";
import {resolveRentalStripeTaxCode,resolveStripeTaxClassification,resolveCatalogAddonTaxClassification} from "./stripeTaxCodes";
import {classifyRentalDelivery,evaluateRentalDeliveryRule,rentalDeliveryRuleFromRow} from "./rentalDeliveryRules";
import {setupServiceCheckoutEnabledForBusiness,setupServicePerProductSelectionEnabledForBusiness} from "./setupCheckoutGate";
import {packageSetupRestricted as isPackageSetupRestricted,PACKAGE_SETUP_UNAVAILABLE_MESSAGE} from "./packageSetupRestriction";
import {attachSetupFinancialSnapshot} from "./financial/setupCheckoutAdapter";
import {rentalPaymentModeFromDepositPercent} from "./rentalPaymentPolicy";
import {safeCheckoutErrorCode,safeProviderErrorDetails} from "./checkoutObservability";
import {eligibleSeasonalFurniturePackages,loadSeasonalFurnitureOffer,seasonalPackagePrice} from "./seasonalFurnitureOffer";
import {loadBannerMatches} from "./themedBannerEligibility";
import {loadElectricalSnapshot,publicElectricalSnapshot} from "./electricalConfiguration";
import {checkoutOrderSummary,rentalOrderSummaryLines,type OrderSummaryLine} from "./checkoutOrderSummary";
import type {RentalPricingRules} from "./rentalPricing";

type QuoteRequest={
 selections:unknown;start:string;end:string;promoCode?:string;email:string;
 powerNeed?:unknown;setupSelected?:boolean;
 setupProductIds?:string[];
 options?:unknown[];operators?:unknown[];themedBanners?:unknown[];themedBannerSelections?:unknown;additionalHours?:number;overnight?:boolean;offer?:string;
};

export class MixedCheckoutQuoteError extends Error {
 readonly providerErrorCode:string;
 readonly safeProviderErrorDetails:Record<string,string>;
 constructor(readonly stage:string,cause:unknown){
  super(cause&&typeof cause==="object"&&"message" in cause&&typeof cause.message==="string"?cause.message:"The authoritative quote could not be calculated.");
  this.name="MixedCheckoutQuoteError";
  this.providerErrorCode=safeCheckoutErrorCode(cause);
  this.safeProviderErrorDetails=safeProviderErrorDetails(cause);
 }
}

/** Internal read-only financial contract. Tenant, verified address, and
 * payment-account readiness come from the existing checkout server context. */
export async function quoteMixedCheckout(db:SupabaseClient,context:{
 businessId:string;destination:VerifiedGoogleAddress;onlinePaymentsReady:boolean;connectedAccountId?:string;taxProvider?:BookingTaxProvider;timing?:CheckoutTiming;
},request:QuoteRequest){
 let stage="request_validation";
 try {
 if(Object.keys(request).some(key=>!["selections","start","end","promoCode","email","setupSelected","setupProductIds","options","operators","themedBanners","themedBannerSelections","additionalHours","overnight","offer","powerNeed"].includes(key)))
  throw Error("The mixed checkout request contains unsupported fields.");
 if([request.options,request.operators,request.themedBanners].some(value=>value!==undefined&&(!Array.isArray(value)||value.length>0))||
  request.additionalHours||request.overnight||(request.offer&&request.offer!=="christmas"))
  throw Error("Product options, operators, themed banners, extended-hours selections and special event offers are unavailable in mixed checkout.");
 if(request.setupSelected!==undefined&&typeof request.setupSelected!=="boolean")throw Error("Invalid setup selection.");
 const selections=parseRentalSelections(request.selections),schedule=packagePreviewSchedule(request.start,request.end);
 const {data:packageSetupSettings,error:packageSetupSettingsError}=await db.from("rental_setup_service_settings")
  .select("allow_package_setup").eq("business_id",context.businessId).maybeSingle();
 if(packageSetupSettingsError)throw Error("Setup eligibility could not be verified.");
 const packageSetupRestricted=isPackageSetupRestricted(packageSetupSettings?.allow_package_setup);
 if(packageSetupRestricted&&!selections.some(line=>line.kind==="rental")&&
  (request.setupSelected===true||Array.isArray(request.setupProductIds)&&request.setupProductIds.length>0))throw Error(PACKAGE_SETUP_UNAVAILABLE_MESSAGE);
 if(request.setupProductIds!==undefined&&(!setupServicePerProductSelectionEnabledForBusiness(context.businessId)||!Array.isArray(request.setupProductIds)||request.setupProductIds.some(id=>typeof id!=="string")))throw Error("Per-product setup selection is unavailable.");
 if(request.setupSelected&&!setupServiceCheckoutEnabledForBusiness(context.businessId))throw Error("Setup service checkout is not enabled.");
 const {businessId,destination}=context;
 const packageIds=selections.filter(line=>line.kind==="package").map(line=>line.id);
 if(!packageIds.length)throw Error("Choose a package for mixed checkout.");
 if(request.offer&&selections.some(line=>line.kind==="rental"))throw Error("Seasonal mixed carts are unavailable.");
 context.timing?.mark("before_package_expansion");
 stage="package_expansion";
 const packages=new Map((await loadPublicRentalPackages(db,businessId,packageIds)).map(pkg=>[pkg.card.id,pkg]));
 if(packages.size!==packageIds.length||[...packages.values()].some(pkg=>!pkg.revision))throw Error("A selected package is unavailable.");
 const seasonalSettings=request.offer?await db.from("booking_settings").select("timezone,allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents").eq("business_id",businessId).single():null;
 if(seasonalSettings?.error)throw Error("Seasonal pricing settings could not be verified.");
 const seasonalOffer=request.offer?await loadSeasonalFurnitureOffer(db,businessId,request.offer,seasonalSettings?.data?.timezone??"America/Phoenix"):null;
 if(request.offer&&!seasonalOffer)throw Error("This seasonal package offer is unavailable.");
 const equipment=mixedCartEquipment(selections,new Map([...packages].map(([id,pkg])=>[id,pkg.items])));
 const ids=equipment.map(item=>item.inventoryItemId);
 const setupEligibleEquipment=mixedCartSetupEquipment(selections,equipment,packageSetupRestricted);
 const setupEligibleIds=new Set(setupEligibleEquipment.map(item=>item.inventoryItemId));
 if(packageSetupRestricted&&request.setupSelected===true&&!setupEligibleEquipment.length)throw Error(PACKAGE_SETUP_UNAVAILABLE_MESSAGE);
 if(request.setupProductIds!==undefined){
  const selectedIds=new Set(request.setupProductIds);
  if(selectedIds.size!==request.setupProductIds.length||request.setupProductIds.some(id=>!setupEligibleIds.has(id))||
   (selectedIds.size>0&&request.setupSelected!==true))throw Error("Setup selection does not match the current cart.");
 }
 const answer=typeof request.powerNeed==="string"&&["electricity","unsure","generator_request"].includes(request.powerNeed)?request.powerNeed:null;
 const baseElectrical=await loadElectricalSnapshot(db,businessId,equipment,answer);
 const generatorSelections=selections.filter(line=>line.kind==="addon");
 const addons=await eligibleCustomerAddons(db,{businessId,powerState:baseElectrical.state,rentalItemIds:ids,
  date:schedule.eventDate,endDate:schedule.pickupDate,startTime:schedule.eventStartTime,endTime:schedule.pickupTime,
  equipment,allowGenerator:true,generatorQuantities:Object.fromEntries(generatorSelections.map(line=>[line.id,line.quantity]))});
 const generators=generatorSelections.filter(line=>addons.some((a:any)=>a.id===line.id&&a.is_power_generator));
 if(generators.length>1)throw Error("Choose one generator type.");
 if(answer==="generator_request"&&!generators.length)throw Error("Choose an available generator.");
 const electrical=publicElectricalSnapshot(generators.length
  ?await loadElectricalSnapshot(db,businessId,equipment,answer,{id:generators[0].id,quantity:generators[0].quantity})
  :baseElectrical);
 context.timing?.mark("before_inventory_and_delivery");
 stage="inventory_and_delivery";
 const [availability,billing,customer,deliverySettings,bookingSettings,options,delivery]=await Promise.all([
  previewMobileRentalAvailability(db,businessId,{items:equipment,schedule,seasonalOffer:seasonalOffer?.code},true),
  db.from("business_billing_settings").select("tax_enabled,tax_calculation_method,tax_display_mode,default_tax_rate_basis_points,default_invoice_item_taxable,default_stripe_tax_code,default_addon_stripe_tax_code,default_service_stripe_tax_code,default_delivery_stripe_tax_code").eq("business_id",businessId).maybeSingle(),
  db.from("customers").select("id,tax_exempt").eq("business_id",businessId).eq("is_deleted",false).ilike("email",request.email.trim().replace(/[\\%_]/g,value=>"\\"+value)).maybeSingle(),
  db.from("delivery_fee_settings").select("delivery_taxable").eq("business_id",businessId).maybeSingle(),
  db.from("booking_settings").select("rental_deposit_percent").eq("business_id",businessId).single(),
  db.from("inventory_item_booking_options").select("id").eq("business_id",businessId).eq("required",true).in("inventory_item_id",ids).limit(1),
  quoteBusinessDeliveryReadOnly(db,businessId,destination),
 ]);
 if(billing.error||customer.error||deliverySettings.error||bookingSettings.error||options.error)throw Error("Checkout settings could not be verified.");
 if(options.data?.length)throw Error("A rental requires a booking option that is unsupported in mixed checkout.");
 if(delivery&&!delivery.eligible)throw Error("This address requires a delivery quote or is outside the service area.");
 const issue=availability.conflicts[0]?.message??mixedResourceShortfalls(availability.packageResources??[])[0];
 if(issue||!availability.packageResources?.length)throw Error(issue??"Equipment availability could not be verified.");
 context.timing?.mark("before_rental_pricing");
 stage="rental_pricing";
 const rentals=await resolveRentalItemPrices(db,{businessId,rentalItemIds:ids,rentalDate:seasonalOffer?.pricingDate??schedule.eventDate,rentalEndDate:seasonalOffer?.pricingDate??schedule.pickupDate});
 if(seasonalOffer){
  const inventory=[...rentals].map(([id,price])=>({id,category:price.item.category}));
  if(eligibleSeasonalFurniturePackages([...packages.values()],inventory).length!==packages.size)throw Error("A selected package is not eligible for this seasonal offer.");
 }
 const seasonalRules:RentalPricingRules={standardRentalHours:24,allowMultiDay:Boolean(seasonalSettings?.data?.allow_multi_day_rentals),additionalDayPricingType:seasonalSettings?.data?.additional_day_pricing_type??"full_price",additionalDayDiscountPercent:Number(seasonalSettings?.data?.additional_day_discount_percent??0),additionalDayFlatRateCents:seasonalSettings?.data?.additional_day_flat_rate_cents==null?null:Number(seasonalSettings.data.additional_day_flat_rate_cents),maxRentalDays:null};
 const categoryIds=[...new Set([...rentals.values()].map(price=>price.item.category_id).filter((id):id is string=>typeof id==="string"&&id.length>0))];
 const categoryRows=categoryIds.length
  ?await db.from("rental_inventory_categories").select("id,name").eq("business_id",businessId).in("id",categoryIds)
  :{data:[],error:null};
 if(categoryRows.error)throw Error("Rental categories could not be verified.");
 const authoritativeCategories=new Map((categoryRows.data??[]).map(row=>[row.id,String(row.name??"").trim()]));
 const setupCategory=(id:string)=>{
  const item=rentals.get(id)?.item;
  return String((item?.category_id?authoritativeCategories.get(item.category_id):null)??item?.category??"");
 };
 if([...rentals.values()].some(price=>price.item.operator_mode==="required"||(price.item.operator_mode==="optional"&&price.item.operator_default_selected===true)))
  throw Error("A rental requires an operator selection that is unsupported in mixed checkout.");
 const seasonalPackagePrices=new Map(seasonalOffer?[...packages].map(([id,pkg])=>[id,seasonalPackagePrice(pkg,seasonalOffer,schedule.eventDate,schedule.pickupDate,seasonalRules)] as const):[]);
 const lines=selections.map(selection=>{
  const pkg=selection.kind==="package"?packages.get(selection.id):undefined;
  const rental=selection.kind==="rental"?rentals.get(selection.id):undefined;
  const addon=selection.kind==="addon"?addons.find((row:{id:string})=>row.id===selection.id):undefined;
  if(selection.kind==="addon"&&(!addon||selection.quantity>Number(addon.max_customer_quantity??1)))throw Error("A selected add-on is unavailable.");
  const categoryForItem=(item:Record<string,unknown>)=>{const categoryId=typeof item.category_id==="string"?item.category_id:"";return categoryId?authoritativeCategories.get(categoryId)??null:null;};
  return {...selection,name:String(pkg?.card.name??rental?.item.name??addon?.name),category:pkg?undefined:(rental?categoryForItem(rental.item as Record<string,unknown>):null),
   unitPriceCents:Number(pkg?(seasonalOffer?seasonalPackagePrices.get(selection.id)!.unitPriceCents:pkg.priceForDate(schedule.eventDate)):rental?.finalRentalPriceCents??addon?.default_unit_price_cents),
   ...(pkg?{revision:pkg.revision,components:pkg.items.map(item=>({...item,category:categoryForItem(rentals.get(item.inventoryItemId)!.item as Record<string,unknown>),name:String(rentals.get(item.inventoryItemId)!.item.name),
    listUnitPriceCents:rentals.get(item.inventoryItemId)!.finalRentalPriceCents}))}:{})};
 });
 let bannerSelections=request.themedBannerSelections;
 if(typeof bannerSelections==="string"){
  try{bannerSelections=JSON.parse(bannerSelections);}catch{throw Error("Invalid banner selections.");}
 }
 if(bannerSelections!==undefined&&!Array.isArray(bannerSelections))throw Error("Invalid banner selections.");
 const requestedBanners=(bannerSelections??[]) as Array<{inventoryItemId:string;bannerId:string}>;
 if(requestedBanners.length>50)throw Error("Too many banners.");
 const matches=requestedBanners.length?await loadBannerMatches(db,businessId,ids,schedule.eventDate):[];
 const requestedAddonIds=new Set(selections.filter(selection=>selection.kind==="addon").map(selection=>selection.id));
 const seenBanners=new Set<string>(),seenBannerIds=new Set<string>();
 const bannerLines=requestedBanners.map(selection=>{
  const match=matches.find(b=>b.id===selection.bannerId&&b.inventoryItemId===selection.inventoryItemId);
  if(!match||seenBanners.has(selection.inventoryItemId)||seenBannerIds.has(selection.bannerId))throw Error("A selected banner is unavailable.");
  if(requestedAddonIds.has(match.catalogId))throw Error("A banner can only be selected once through the compatible themed banner picker.");
  seenBanners.add(selection.inventoryItemId);seenBannerIds.add(selection.bannerId);
  return {kind:"banner" as const,id:match.id,inventoryItemId:match.inventoryItemId,name:match.name,quantity:1,unitPriceCents:match.unitPriceCents,isTaxable:match.isTaxable,taxCode:match.taxCode};
 });
 const allLines=[...lines,...bannerLines];
 context.timing?.mark("before_delivery_policy");
 stage="delivery_policy";
 const deliveryFeeRule=await db.from("rental_delivery_rules").select("*").eq("business_id",businessId).eq("active",true).limit(1).maybeSingle();
 if(deliveryFeeRule.error&&deliveryFeeRule.error.code!=="42P01")throw Error("Rental delivery rules could not be verified.");
 const classification=classifyRentalDelivery(equipment.map(item=>({
  kind:"rental",category:rentals.get(item.inventoryItemId)?.item.category,quantity:item.quantity,
 })));
 const ruleResult=evaluateRentalDeliveryRule(rentalDeliveryRuleFromRow(deliveryFeeRule.data),{
  classification,
  rentalSubtotalCents:lines.filter(line=>line.kind!=="addon").reduce((sum,line)=>sum+line.unitPriceCents*line.quantity,0),pickup:false,zone:destination.city,
 });
 if(!ruleResult.eligible)throw Error(ruleResult.message);
 context.timing?.mark("before_promotion");
 stage="promotion";
 const deliveryFee=ruleResult.feeCents??delivery?.feeCents??0,code=request.promoCode?.trim();
 if(code&&[...packages.values()].some(pkg=>!pkg.allowPromotions))throw Error("Promo codes do not apply to one or more selected packages.");
 const promo=code?await validateRentalPromo(db,{businessId,code,customerId:customer.data?.id,email:request.email,
  deliveryFeeCents:deliveryFee,items:lines.filter(line=>line.kind!=="addon").map(line=>({...line,rentalUnitPriceCents:line.unitPriceCents}))}):null;
 if(promo&&!promo.ok)throw Error(promo.error);
 const orderPromo=promo?.ok&&promo.snapshot.appliesTo==="order";
 const eligible=promo?.ok&&!orderPromo?(await loadPromotionEligibility(db,businessId,promo.discountId)).eligibleIds:null;
 const taxableDefault=billing.data?.default_invoice_item_taxable??true;
 const taxCategoryIds=[...new Set([...rentals.values()].map(price=>price.item.category_id).filter(Boolean))];
 const categories=taxCategoryIds.length?await db.from("rental_inventory_categories").select("id,tax_code").eq("business_id",businessId).in("id",taxCategoryIds):{data:[],error:null};
 if(categories.error)throw Error("Checkout tax settings could not be verified.");
 const categoryTaxCodes=new Map(categories.data?.map(row=>[row.id,row.tax_code]));
 const taxPart=(id:string)=>{
  const item=rentals.get(id)!.item;
  return {taxable:item.is_taxable??taxableDefault,taxCode:resolveRentalStripeTaxCode({itemTaxCode:item.tax_code,
   categoryTaxCode:categoryTaxCodes.get(item.category_id),businessDefaultTaxCode:billing.data?.default_stripe_tax_code}).taxCode};
 };
 context.timing?.mark("before_setup_pricing");
 stage="setup_pricing";
 const setupModule=await import("./rentalSetupService");
 const {data:setupSettings,error:setupError}=typeof request.setupSelected==="boolean"&&setupServiceCheckoutEnabledForBusiness(context.businessId)
  ?await db.from("rental_setup_service_settings").select("*").eq("business_id",businessId).maybeSingle()
  :{data:null,error:null};
 if(setupError)throw Error("Setup pricing could not be verified.");
 const setupRule=setupSettings?{enabled:Boolean(setupSettings.enabled),name:String(setupSettings.service_name),description:setupSettings.service_description??null,minimumChargeCents:Number(setupSettings.minimum_charge_cents??0),pricesByCategory:setupSettings.prices_by_category??{},productOverrides:setupSettings.product_overrides??{}}:undefined;
 const setupEquipment=request.setupProductIds===undefined?setupEligibleEquipment:setupEligibleEquipment.filter(item=>request.setupProductIds!.includes(item.inventoryItemId));
 const setupQuantities=setupModule.groupSetupQuantities(setupEquipment.map(item=>({
  id:item.inventoryItemId,category:setupCategory(item.inventoryItemId),quantity:item.quantity,
 })),setupRule?.productOverrides);
 const setupFee=setupModule.calculateSetupServiceFee(setupRule,setupQuantities);
 if(request.setupSelected&&!setupFee.eligible)throw Error("Setup and teardown is unavailable for the selected rentals.");
 const perProductGateEnabled = typeof setupServicePerProductSelectionEnabledForBusiness === "function" && setupServicePerProductSelectionEnabledForBusiness(context.businessId);
 const perProductSetup = request.setupSelected && perProductGateEnabled
  ? setupModule.quoteSetupServiceSelection(setupRule,{
    selectedProductIds:request.setupProductIds ?? setupEquipment.map(item=>item.inventoryItemId),
    equipment:setupEquipment.map(item=>({inventoryItemId:item.inventoryItemId,category:setupCategory(item.inventoryItemId),quantity:item.quantity})),
    packageRevision:selections.filter(line=>line.kind==="package").map(line=>packages.get(line.id)?.revision).filter(Boolean).join(",")||null,
    packageComposition:selections.filter(line=>line.kind==="package").map(line=>({id:line.id,quantity:line.quantity,revision:packages.get(line.id)?.revision,components:packages.get(line.id)?.items})),
   }) : null;

 const taxLines=allLines.flatMap((line):BookingTaxLine[]=>{
  const amountCents=line.unitPriceCents*line.quantity,discountEligible=line.kind!=="addon"&&(!eligible||eligible.has(line.id));
  if(line.kind==="banner"){const classification=resolveCatalogAddonTaxClassification({name:line.name,taxable:line.isTaxable,taxCode:line.taxCode,defaultAddonTaxCode:billing.data?.default_addon_stripe_tax_code,automaticTax:Boolean(billing.data?.tax_enabled)&&billing.data?.tax_calculation_method==="automatic"&&!customer.data?.tax_exempt});return [{id:`banner:${line.id}:${line.inventoryItemId}`,amountCents,...classification,discountEligible:false}];}
  if(line.kind==="addon"){const addon=addons.find((row:any)=>row.id===line.id);const classification=resolveCatalogAddonTaxClassification({name:addon?.name??"Catalog add-on",taxable:Boolean(addon?.is_taxable),taxCode:addon?.tax_code,defaultAddonTaxCode:billing.data?.default_addon_stripe_tax_code,automaticTax:Boolean(billing.data?.tax_enabled)&&billing.data?.tax_calculation_method==="automatic"&&!customer.data?.tax_exempt});return [{id:`addon:${line.id}`,amountCents,...classification,discountEligible:false}];}
  if(line.components)return mixedPackageTaxLines(line.id,amountCents,line.components.map(part=>({...part,...taxPart(part.inventoryItemId)})),discountEligible);
  return [{id:line.id,amountCents,...taxPart(line.id),discountEligible}];
 });
 const setupClassification=setupSettings&&request.setupSelected?resolveStripeTaxClassification({component:"Setup and teardown",taxable:setupSettings.taxable,defaultTaxable:taxableDefault,serviceTaxCode:setupSettings.tax_code,serviceDefaultTaxCode:billing.data?.default_service_stripe_tax_code,automaticTax:Boolean(billing.data?.tax_enabled)&&billing.data?.tax_calculation_method==="automatic"&&!customer.data?.tax_exempt,requireServiceCode:true}):null;
 if(perProductSetup?.selected&&setupClassification) {
  for(const product of perProductSetup.selectedProducts) taxLines.push({id:`rental_setup_service:product:${product.inventoryItemId}`,amountCents:product.quantity*product.unitRateCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:Boolean(orderPromo)});
  if(perProductSetup.minimumChargeAdjustmentCents>0) taxLines.push({id:"rental_setup_service:minimum",amountCents:perProductSetup.minimumChargeAdjustmentCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:Boolean(orderPromo)});
 } else if(request.setupSelected&&setupFee.eligible&&setupClassification) taxLines.push({id:setupModule.RENTAL_SETUP_SERVICE_ID,amountCents:setupFee.feeCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:false});
 const settings={taxEnabled:Boolean(billing.data?.tax_enabled),calculationMethod:billing.data?.tax_calculation_method==="automatic"?"automatic" as const:"manual" as const,
  displayMode:billing.data?.tax_display_mode==="inclusive"?"inclusive" as const:"exclusive" as const,manualTaxRateBasisPoints:Number(billing.data?.default_tax_rate_basis_points??0),defaultInvoiceItemTaxable:taxableDefault};
 const deliveryClassification=resolveStripeTaxClassification({component:"Delivery",taxable:deliverySettings.data?.delivery_taxable??false,defaultTaxable:taxableDefault,deliveryDefaultTaxCode:billing.data?.default_delivery_stripe_tax_code,automaticTax:settings.taxEnabled&&settings.calculationMethod==="automatic"&&!customer.data?.tax_exempt&&deliveryFee>0});
 const depositPercent=Math.max(0,Math.min(100,Number(bookingSettings.data.rental_deposit_percent??25)));
 if(depositPercent>0&&!context.onlinePaymentsReady)throw Error("Online payment is temporarily unavailable for this rental business.");
 context.timing?.mark("before_tax_and_financial_quote");
 stage="tax_and_financial_quote";
 const tax=await calculateMixedCheckoutFinance({lines:taxLines,discountCents:promo?.ok?promo.discountCents:0,
  discountIncludesDelivery:Boolean(orderPromo),delivery:{id:"delivery",amountCents:deliveryFee,taxable:deliveryClassification.taxable,taxCode:deliveryClassification.taxCode},
  settings,exempt:Boolean(customer.data?.tax_exempt),depositPercent,
  depositExcludedLineIds:request.setupSelected&&setupFee.eligible?new Set([setupModule.RENTAL_SETUP_SERVICE_ID,...taxLines.filter(line=>line.id.startsWith(`${setupModule.RENTAL_SETUP_SERVICE_ID}:`)).map(line=>line.id)]):undefined
 },context.taxProvider??bookingTaxProvider(context.connectedAccountId,{line1:destination.streetAddress,city:destination.city,state:destination.state,postal_code:destination.postalCode,country:destination.country},settings.displayMode,undefined,context.timing));
 let paymentQuote=tax;
 if(perProductSetup?.selected) {
  const setupLines=tax.snapshot.lines.filter(line=>line.id.startsWith("rental_setup_service:product:")||line.id==="rental_setup_service:minimum");
  const setupPrincipalCents=setupLines.reduce((sum,line)=>sum+line.amountCents,0);
  const setupTaxCents=setupLines.reduce((sum,line)=>sum+line.taxCents,0);
  const paymentMode=rentalPaymentModeFromDepositPercent(depositPercent);
  const eligibleDepositBasis=Math.max(0,tax.totalCents-setupPrincipalCents-setupTaxCents);
  const correctedDepositCents=paymentMode.kind==="full_payment"?tax.totalCents:paymentMode.kind==="invoice_later"?0:Math.min(tax.totalCents,Math.round(eligibleDepositBasis*paymentMode.percent/100));
  paymentQuote={...tax,depositCents:correctedDepositCents,remainingBalanceCents:tax.totalCents-correctedDepositCents};
 } else if(request.setupSelected&&setupFee.eligible) {
  const setupLines=tax.snapshot.lines.filter(line=>line.id===setupModule.RENTAL_SETUP_SERVICE_ID||line.id.startsWith(`${setupModule.RENTAL_SETUP_SERVICE_ID}:`));
  const setupPrincipalCents=setupLines.reduce((sum,line)=>sum+line.amountCents,0);
  const setupTaxCents=setupLines.reduce((sum,line)=>sum+line.taxCents,0);
  const paymentMode=rentalPaymentModeFromDepositPercent(depositPercent);
  const eligibleDepositBasis=Math.max(0,tax.totalCents-setupPrincipalCents-setupTaxCents);
  const correctedDepositCents=paymentMode.kind==="full_payment"?tax.totalCents:paymentMode.kind==="invoice_later"?0:Math.min(tax.totalCents,Math.round(eligibleDepositBasis*paymentMode.percent/100));
  paymentQuote={...tax,depositCents:correctedDepositCents,remainingBalanceCents:tax.totalCents-correctedDepositCents};
 }
 context.timing?.mark("before_financial_snapshot");
 stage="financial_snapshot";
 let setupSnapshot=perProductSetup?setupModule.setupServiceSelectionSnapshot(setupRule!,perProductSetup):setupRule&&setupFee.eligible&&typeof request.setupSelected==="boolean"?setupModule.setupServiceSnapshot(setupRule,setupQuantities,setupFee.feeCents,request.setupSelected):null;
 if(perProductSetup&&setupRule) {
  const enriched=attachSetupFinancialSnapshot({checkout:{totalCents:paymentQuote.totalCents,depositCents:paymentQuote.depositCents,remainingBalanceCents:paymentQuote.remainingBalanceCents,snapshot:{}},setupRule,setupQuote:perProductSetup,acceptedLines:tax.snapshot.lines});
  setupSnapshot=(enriched as {setupService?:typeof setupSnapshot}).setupService??setupSnapshot;
 }
 if(setupSnapshot)Object.assign(tax.snapshot,{setupService:setupSnapshot});
 if(seasonalOffer)Object.assign(tax.snapshot,{seasonalOffer:{id:seasonalOffer.id,code:seasonalOffer.code,deliveryDate:seasonalOffer.deliveryDate,pickupDate:seasonalOffer.pickupDate,pricingDate:seasonalOffer.pricingDate,includedDays:seasonalOffer.includedDays}});
 const summaryLines:OrderSummaryLine[]=allLines.flatMap((line):OrderSummaryLine[]=>{
  const quantity=line.quantity,amountCents=line.unitPriceCents*quantity;
  if(line.kind==="rental"){
   const price=rentals.get(line.id)!;
   return rentalOrderSummaryLines({id:line.id,name:line.name,quantity,baseUnitCents:price.baseUnitPriceCents,
    additionalDaysCents:(price.totalUnitPriceCents-price.baseUnitPriceCents)*quantity,totalCents:amountCents});
  }
  if(line.kind==="package"){
   const seasonal=seasonalPackagePrices.get(line.id);
   const extra=seasonal?(seasonal.unitPriceCents-seasonal.basePriceCents)*quantity:0;
   return [{id:"package:"+line.id,kind:"package",name:line.name,quantity,amountCents:amountCents-extra},
    ...(extra?[{id:"days:package:"+line.id,kind:"additional_days" as const,name:"Additional rental days · "+line.name,quantity:1,amountCents:extra}]:[])];
  }
  const generator=line.kind==="addon"&&addons.some((a:any)=>a.id===line.id&&a.is_power_generator);
  return [{id:line.kind+":"+line.id+(line.kind==="banner"?":"+line.inventoryItemId:""),
   kind:line.kind==="banner"?"banner":generator?"generator":"accessory",name:line.name,quantity,amountCents}];
 });
 if(setupSnapshot?.selected&&setupSnapshot.feeCents>0)summaryLines.push({id:"setup",kind:"setup",name:setupSnapshot.name??"Setup and teardown",quantity:1,amountCents:setupSnapshot.feeCents});
 const orderSummary=checkoutOrderSummary(summaryLines,paymentQuote.subtotalCents,promo?.ok?promo.code??null:null,rentalPaymentModeFromDepositPercent(depositPercent));
 return {orderSummary,businessId,electrical,currency:"USD" as const,paymentMode:rentalPaymentModeFromDepositPercent(depositPercent),schedule,seasonalOffer:seasonalOffer?{id:seasonalOffer.id,code:seasonalOffer.code,deliveryDate:seasonalOffer.deliveryDate,pickupDate:seasonalOffer.pickupDate,pricingDate:seasonalOffer.pricingDate,includedDays:seasonalOffer.includedDays}:null,lines:allLines,equipment,delivery,discount:promo?.ok?promo.snapshot:null,setupService:setupSnapshot,...paymentQuote,
  addonSubtotalCents:allLines.filter(line=>line.kind==="addon"||line.kind==="banner").reduce((sum,line)=>sum+line.unitPriceCents*line.quantity,0),
  rentalSubtotalCents:lines.filter(line=>line.kind!=="addon").reduce((sum,line)=>sum+line.unitPriceCents*line.quantity,0),
  paymentAllocation:mixedCheckoutPaymentAllocation(paymentQuote)};
 } catch(error){
  if(error instanceof MixedCheckoutQuoteError)throw error;
  throw new MixedCheckoutQuoteError(stage,error);
 }
}
