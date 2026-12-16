import type { SupabaseClient } from "@supabase/supabase-js";
import { zonedDateTimeToUtc, weekdayForDate, formatBusinessLocalInput } from "./bookingTime.ts";
import { sharedInventoryCartConflict } from "./rentalSharedInventory.ts";
import { quoteRental } from "./rentalQuote.ts";
import { validateRentalPromo } from "./discounts.ts";
import { quoteBusinessDeliveryReadOnly } from "./deliveryQuote.ts";
import { loadAutomaticTaxPreviewConfiguration } from "./automaticTaxPreview.ts";
import { resolveGoogleAddress, verifyGooglePlace, type VerifiedGoogleAddress } from "./googleAddress.ts";
import { resolveRentalItemPrice } from "./rentalDatePricing.ts";
import { resolveRentalStripeTaxCode } from "./stripeTaxCodes.ts";
import { createHash } from "node:crypto";
import { validateRentalSchedule } from "@servonas/shared";
import {loadPublicRentalPackages} from "./publicRentalPackages";
import {allocateBundleRevenue} from "./rentalBundleResolver";

type Selection = { inventoryItemId: string; quantity: number };
type Schedule = { eventDate: string; eventStartTime: string; pickupDate: string; pickupTime: string; deliveryDate?: string; deliveryTime?: string };
type PackageResources = { inventoryItemId:string; name:string; required:number; stock:number; available:number }[];
type Conflict = { code: "INVENTORY_UNAVAILABLE" | "SCHEDULING_RESTRICTED" | "BLACKOUT" | "INVALID_WINDOW"; inventoryItemId: string | null; message: string };
const activeStatuses=["pending_payment","paid","confirmed"];
export function mobileRentalQuoteFingerprint(result:any){return createHash("sha256").update(JSON.stringify({timezone:result.timezone,availability:result.availability.availability,bundle:result.bundle?{id:result.bundle.id,priceCents:result.bundle.priceCents,lineAllocations:result.bundle.lineAllocations}:null,lines:result.quote.lines,addons:result.quote.addons,setupService:result.quote.setupService,subtotalCents:result.quote.subtotalCents,discountCents:result.quote.discountCents,deliveryFeeCents:result.quote.deliveryFeeCents,taxCents:result.quote.taxCents,totalCents:result.quote.totalCents,depositCents:result.quote.depositCents,taxDisplayMode:result.taxDisplayMode,delivery:result.delivery?{feeCents:result.delivery.feeCents,distanceMiles:result.delivery.distanceMiles}:null})).digest("hex");}

export type MobileRentalAvailability = { timezone:string; available:boolean; conflicts:Conflict[]; availability:Array<{inventoryItemId:string;requestedQuantity:number;availableQuantity:number}>; packageResources?:PackageResources; packageListingLimits?:{name:string;capacity:number}[] };

/**
 * The mobile version of the public rental availability read path. It reads the
 * same reservations, amendment holds, inventory requirements, blackouts, and
 * booking hours, but neither creates a reservation nor changes a hold.
 */
export async function previewMobileRentalAvailability(db:SupabaseClient,businessId:string,input:{items:Selection[];bundleId?:string;schedule:Schedule;seasonalOffer?:string},packagePreview=false):Promise<MobileRentalAvailability>{
 const [{data:business,error:businessError},{data:settings,error:settingsError},{data:hours,error:hoursError}]=await Promise.all([
  db.from("businesses").select("id,timezone,industry_profile").eq("id",businessId).maybeSingle(),
  db.from("booking_settings").select("timezone,buffer_minutes,minimum_notice_hours,maximum_days_ahead,rental_duration_minutes,standard_rental_hours,allow_multi_day_rentals,max_rental_days").eq("business_id",businessId).maybeSingle(),
  db.from("booking_availability").select("weekday,start_time,end_time").eq("business_id",businessId).eq("active",true),
 ]);
 if(businessError||settingsError||hoursError||!business)throw new Error("Rental availability is unavailable.");
 if(business.industry_profile!=="party_rental")throw new Error("Rental booking is not enabled for this workspace.");
 const timezone=settings?.timezone??business.timezone, buffer=Math.max(0,Number(settings?.buffer_minutes??(packagePreview?60:0)));
 const scheduleError=validateRentalSchedule(input.schedule,{minimumNoticeHours:Number(settings?.minimum_notice_hours??0),maximumDaysAhead:Number(settings?.maximum_days_ahead??365),rentalDurationMinutes:Number(settings?.rental_duration_minutes??0),standardRentalHours:Number(settings?.standard_rental_hours??24),allowMultiDayRentals:input.seasonalOffer?true:Boolean(settings?.allow_multi_day_rentals),maxRentalDays:input.seasonalOffer?null:settings?.max_rental_days==null?null:Number(settings.max_rental_days)},timezone);
 if(scheduleError)return{timezone,available:false,conflicts:[{code:"INVALID_WINDOW",inventoryItemId:null,message:scheduleError}],availability:[]};
 const startsAt=zonedDateTimeToUtc(input.schedule.eventDate,input.schedule.eventStartTime,timezone),endsAt=zonedDateTimeToUtc(input.schedule.pickupDate,input.schedule.pickupTime,timezone);
 if(packagePreview&&(formatBusinessLocalInput(startsAt.toISOString(),timezone)!==`${input.schedule.eventDate}T${input.schedule.eventStartTime}`||formatBusinessLocalInput(endsAt.toISOString(),timezone)!==`${input.schedule.pickupDate}T${input.schedule.pickupTime}`))throw Error("Choose times that exist in the workspace timezone.");
 if(endsAt<=startsAt)return{timezone,available:false,conflicts:[{code:"INVALID_WINDOW",inventoryItemId:null,message:"Choose a pickup time after the event start."}],availability:[]};
 const publicPackage=input.bundleId?(await loadPublicRentalPackages(db,businessId,input.bundleId))[0]:null;
 if(input.bundleId&&!publicPackage)throw new Error("This rental package is no longer available.");
 const requestedItems=publicPackage?publicPackage.items:input.items;
 const ids=[...new Set(requestedItems.map(item=>item.inventoryItemId))];
 const [{data:listings,error:listingsError},{data:requirements,error:requirementsError},{data:blackouts,error:blackoutError}]=await Promise.all([
  db.from("inventory_items").select("id,name,stock_quantity,allow_quantity,active").eq("business_id",businessId).in("id",ids),
  db.from("rental_listing_inventory_requirements").select("listing_inventory_item_id,resource_inventory_item_id,quantity_required").eq("business_id",businessId).in("listing_inventory_item_id",ids),
  db.from("booking_blackouts").select("starts_at,ends_at").eq("business_id",businessId).lt("starts_at",endsAt.toISOString()).gt("ends_at",startsAt.toISOString()),
 ]);
 if(listingsError||requirementsError||blackoutError)throw new Error("Rental availability is unavailable.");
 const listingById=new Map((listings??[]).filter((row:any)=>row.active).map((row:any)=>[row.id,row]));
 if(packagePreview&&listingById.size!==ids.length)throw new Error("Choose active products from this workspace.");
 const requirementsByListing=new Map<string,Array<{inventoryItemId:string;quantityRequired:number}>>();
 for(const row of requirements??[])(requirementsByListing.get(row.listing_inventory_item_id)??requirementsByListing.set(row.listing_inventory_item_id,[]).get(row.listing_inventory_item_id)!).push({inventoryItemId:row.resource_inventory_item_id,quantityRequired:Math.max(1,Number(row.quantity_required))});
 if(packagePreview&&ids.some(id=>!requirementsByListing.has(id)))throw Error("Selected rentals are missing configured equipment.");
 const normalized=new Map<string,number>();for(const item of requestedItems)normalized.set(item.inventoryItemId,(normalized.get(item.inventoryItemId)??0)+item.quantity);
 const selected=[...normalized].map(([id,quantity])=>({id,name:listingById.get(id)?.name??"Rental",required_inventory:requirementsByListing.get(id)??[{inventoryItemId:id,quantityRequired:1}],quantity}));
 const conflicts:Conflict[]=[];
 for(const item of selected){const listing=listingById.get(item.id);if(!listing||item.quantity>(listing.allow_quantity?Number(listing.stock_quantity):Math.min(1,Number(listing.stock_quantity))))conflicts.push({code:"INVENTORY_UNAVAILABLE",inventoryItemId:item.id,message:"A selected rental is unavailable."});}
 const shared=sharedInventoryCartConflict(selected, Object.fromEntries(selected.map(item=>[item.id,item.quantity])));if(shared&&!packagePreview)conflicts.push({code:"INVENTORY_UNAVAILABLE",inventoryItemId:null,message:"These rentals use shared equipment and cannot be booked together."});
 const weekday=weekdayForDate(input.schedule.eventDate),onSchedule=(hours??[]).some((row:any)=>Number(row.weekday)===weekday&&input.schedule.eventStartTime>=String(row.start_time).slice(0,5)&&input.schedule.eventStartTime<=String(row.end_time).slice(0,5));
 if(!onSchedule)conflicts.push({code:"SCHEDULING_RESTRICTED",inventoryItemId:null,message:"Choose an event start time within the business’s available hours."});
 if((blackouts??[]).length)conflicts.push({code:"BLACKOUT",inventoryItemId:null,message:"The selected rental time is blocked."});
 const resourceIds=[...new Set(selected.flatMap(item=>item.required_inventory.map(requirement=>requirement.inventoryItemId)))];
 const inventoryStart=packagePreview?zonedDateTimeToUtc(input.schedule.eventDate,"00:00",timezone):startsAt;
 const inventoryEnd=packagePreview?zonedDateTimeToUtc(input.schedule.pickupDate,"23:59",timezone):endsAt;
 const queryStart=new Date(inventoryStart.getTime()-buffer*60_000).toISOString(),queryEnd=new Date(inventoryEnd.getTime()+buffer*60_000).toISOString();
 const [{data:resources,error:resourcesError},{data:reservations,error:reservationError},{data:holds,error:holdError},{data:blockedDates,error:blockedDatesError}]=await Promise.all([
  resourceIds.length?db.from("inventory_items").select("id,name,stock_quantity,active").eq("business_id",businessId).in("id",resourceIds):Promise.resolve({data:[],error:null}),
  resourceIds.length?db.from("booking_inventory_reservations").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,bookings!inner(status)").eq("business_id",businessId).in("resource_inventory_item_id",resourceIds).in("bookings.status",activeStatuses).lt("rental_starts_at",queryEnd).gt("rental_ends_at",queryStart):Promise.resolve({data:[],error:null}),
  resourceIds.length?db.from("booking_amendment_inventory_holds").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,booking_amendments!inner(status,expires_at)").eq("business_id",businessId).in("resource_inventory_item_id",resourceIds).in("booking_amendments.status",["pending_payment","payment_processing"]).gt("booking_amendments.expires_at",new Date().toISOString()).lt("rental_starts_at",queryEnd).gt("rental_ends_at",queryStart):Promise.resolve({data:[],error:null}),
  resourceIds.length?db.from("blocked_dates").select("inventory_item_id").eq("business_id",businessId).in("inventory_item_id",packagePreview?[...new Set([...ids,...resourceIds])]:resourceIds).gte("blocked_date",input.schedule.eventDate).lte("blocked_date",input.schedule.pickupDate):Promise.resolve({data:[],error:null}),
 ]);
 if(resourcesError||reservationError||holdError||blockedDatesError)throw new Error("Rental availability is unavailable.");
 const capacity=new Map((resources??[]).filter((row:any)=>row.active).map((row:any)=>[row.id,Number(row.stock_quantity)]));
 const blockedResources=new Set((blockedDates??[]).map((row:any)=>row.inventory_item_id));
 const overlapStart=packagePreview?new Date(queryStart):startsAt,overlapEnd=packagePreview?new Date(queryEnd):endsAt;
 const used=new Map<string,number>();for(const row of [...(reservations??[]),...(packagePreview?[]:holds??[])] as any[]){const start=new Date(row.rental_starts_at),end=new Date(row.rental_ends_at);if(start<overlapEnd&&end>overlapStart)used.set(row.resource_inventory_item_id,(used.get(row.resource_inventory_item_id)??0)+Number(row.quantity??0));}
 if(packagePreview){
  const heldResources=new Set((holds??[]).map(row=>row.resource_inventory_item_id));
  const required=new Map<string,number>();
  for(const item of selected)for(const resource of item.required_inventory)required.set(resource.inventoryItemId,(required.get(resource.inventoryItemId)??0)+item.quantity*resource.quantityRequired);
  const packageResources=[...required].map(([id,quantity])=>{
   const resource=resources?.find(row=>row.id===id),stock=capacity.get(id)??0;
   const blocked=heldResources.has(id)||blockedResources.has(id)||selected.some(item=>blockedResources.has(item.id)&&item.required_inventory.some(requirement=>requirement.inventoryItemId===id));
   return {inventoryItemId:id,name:resource?.name??"Unavailable equipment",required:quantity,stock,available:blocked?0:Math.max(0,stock-(used.get(id)??0))};
  });
  const packageListingLimits=selected.map(item=>{
   const listing=listingById.get(item.id);
   return {name:item.name,capacity:Math.floor((listing.allow_quantity?listing.stock_quantity:Math.min(1,listing.stock_quantity))/item.quantity)};
  });
  return {timezone,available:false,conflicts,availability:[],packageResources,packageListingLimits};
 }
 const availability=selected.map(item=>{const itemBlocked=item.required_inventory.some(requirement=>blockedResources.has(requirement.inventoryItemId));const availableQuantity=itemBlocked?0:Math.max(0,Math.min(...item.required_inventory.map(requirement=>Math.floor(Math.max(0,(capacity.get(requirement.inventoryItemId)??0)-(used.get(requirement.inventoryItemId)??0))/requirement.quantityRequired))));if(itemBlocked)conflicts.push({code:"BLACKOUT",inventoryItemId:item.id,message:"A selected rental is blocked for that date."});else if(availableQuantity<item.quantity)conflicts.push({code:"INVENTORY_UNAVAILABLE",inventoryItemId:item.id,message:"The selected rental quantity is unavailable for that time."});return{inventoryItemId:item.id,requestedQuantity:item.quantity,availableQuantity};});
 return{timezone,available:conflicts.length===0,conflicts,availability};
}

async function verifiedDelivery(input:{placeId?:string;address?:{line1:string;city:string;state:string;postalCode:string;country:string}}):Promise<VerifiedGoogleAddress>{
 if(input.placeId){const result=await verifyGooglePlace(input.placeId);if(result)return result;}
 if(input.address){const result=await resolveGoogleAddress({line1:input.address.line1,city:input.address.city,region:input.address.state,postalCode:input.address.postalCode,countryCode:input.address.country});if(result.status==="verified"&&result.normalizedAddress&&result.formattedAddress)return{formattedAddress:result.formattedAddress,streetAddress:result.normalizedAddress.line1??"",unit:result.normalizedAddress.line2??"",city:result.normalizedAddress.city??"",state:result.normalizedAddress.region??"",postalCode:result.normalizedAddress.postalCode??"",country:result.normalizedAddress.countryCode??"US",latitude:result.coordinates?.latitude??null,longitude:result.coordinates?.longitude??null};}
 throw new Error("Delivery address could not be verified.");
}

export async function previewMobileRentalQuote(db:SupabaseClient,businessId:string,input:{items:Selection[];bundleId?:string;setupProductIds?:string[];addons:Array<{addonId:string;quantity:number}>;schedule:Schedule;promoCode?:string;customerId?:string;customerEmail?:string;delivery?:{placeId?:string;address?:{line1:string;city:string;state:string;postalCode:string;country:string}};authorizedUnitPriceOverrides?:Array<{inventoryItemId:string;unitPriceCents:number}>},staffPricingOverrideAuthorized:boolean){
 const publicPackage=input.bundleId?(await loadPublicRentalPackages(db,businessId,input.bundleId))[0]:null;
 if(input.bundleId&&!publicPackage)throw new Error("This rental package is no longer available.");
 if(publicPackage&&input.promoCode)throw new Error("Remove the promo code to review this package. Package promotions are not available in mobile assisted booking.");
 const effectiveItems=publicPackage?publicPackage.items:input.items;
 const availability=await previewMobileRentalAvailability(db,businessId,{...input,items:effectiveItems});if(!availability.available)throw new Error(availability.conflicts[0]?.message??"The requested rentals are unavailable.");
 const ids=[...new Set(effectiveItems.map(item=>item.inventoryItemId))],addonIds=[...new Set(input.addons.map(addon=>addon.addonId))];
 const [{data:inventory,error:inventoryError},{data:addons,error:addonError},{data:settings,error:settingsError}]=await Promise.all([
  db.from("inventory_items").select("id,name,category,daily_price_cents,stock_quantity,allow_quantity,active,is_taxable,tax_code,rental_inventory_categories(tax_code)").eq("business_id",businessId).in("id",ids),
  addonIds.length?db.from("job_addon_catalog").select("id,name,default_unit_price_cents,is_taxable,tax_code,is_active,customer_visible,visibility,inventory_item_id").eq("business_id",businessId).in("id",addonIds):Promise.resolve({data:[],error:null}),
  db.from("booking_settings").select("timezone,rental_deposit_percent").eq("business_id",businessId).maybeSingle(),
 ]);if(inventoryError||addonError||settingsError)throw new Error("Rental quote is unavailable.");
 const overrides=new Map((input.authorizedUnitPriceOverrides??[]).map(item=>[item.inventoryItemId,item.unitPriceCents]));if(overrides.size&&!staffPricingOverrideAuthorized)throw new Error("A staff pricing override is not authorized.");
 const verifiedAddress=input.delivery?await verifiedDelivery(input.delivery):null;
 const delivery=verifiedAddress?await quoteBusinessDeliveryReadOnly(db,businessId,verifiedAddress):null;if(delivery&&!delivery.eligible&&!delivery.requiresQuote)throw new Error("Delivery is outside the service area.");
 const deliveryFeeCents=delivery?.feeCents??0;
 const prices=new Map(await Promise.all(ids.map(async id=>{
  if(overrides.has(id))return [id,overrides.get(id)!] as const;
  const price=await resolveRentalItemPrice(db,{businessId,rentalItemId:id,rentalDate:input.schedule.eventDate,rentalEndDate:input.schedule.pickupDate});
  return [id,price.finalRentalPriceCents] as const;
 })));
 const packageAllocations=publicPackage?allocateBundleRevenue(effectiveItems.map(item=>({inventoryItemId:item.inventoryItemId,quantity:item.quantity,listUnitPriceCents:prices.get(item.inventoryItemId)!})),publicPackage.priceForDate(input.schedule.eventDate)):null;
 const packageLineAmounts=packageAllocations?new Map(packageAllocations.map(line=>[line.inventoryItemId,line.lineTotalCents])):undefined;
 const promo=input.promoCode?await validateRentalPromo(db,{businessId,code:input.promoCode,items:effectiveItems.map(item=>({id:item.inventoryItemId,quantity:item.quantity,unitPriceCents:prices.get(item.inventoryItemId)!})),customerId:input.customerId,email:input.customerEmail,deliveryFeeCents}):null;
 if(promo&&!promo.ok&&promo.reason!=="below_minimum")throw new Error(promo.error);
 const tax=await loadAutomaticTaxPreviewConfiguration(db as any,businessId,async()=>{
  if(!verifiedAddress)throw new Error("Verify the delivery address before calculating automatic tax.");
  return {line1:verifiedAddress.streetAddress,city:verifiedAddress.city,state:verifiedAddress.state,postal_code:verifiedAddress.postalCode,country:verifiedAddress.country};
 });
 const customerQuery=db.from("customers").select("tax_exempt").eq("business_id",businessId).eq("is_deleted",false);
 const customer=input.customerId?await customerQuery.eq("id",input.customerId).maybeSingle():input.customerEmail?await customerQuery.ilike("email",input.customerEmail.trim().replace(/[\\%_]/g,c=>"\\"+c)).maybeSingle():null;
 if(customer?.error||(input.customerId&&!customer?.data))throw new Error("Customer tax status could not be verified.");
 const quote=await quoteRental({
  businessId,
  items:(inventory??[]).map(row=>({id:row.id,businessId,name:row.name,category:row.category,dailyPriceCents:prices.get(row.id)!,stockQuantity:Number(row.stock_quantity),allowQuantity:row.allow_quantity,active:row.active,taxable:row.is_taxable??tax.settings.defaultInvoiceItemTaxable,taxCode:resolveRentalStripeTaxCode({itemTaxCode:row.tax_code,categoryTaxCode:(row.rental_inventory_categories as {tax_code?:string|null}|null)?.tax_code,businessDefaultTaxCode:tax.defaultTaxCode}).taxCode})),
  lines:effectiveItems.map(item=>({inventoryItemId:item.inventoryItemId,quantity:item.quantity})),
  authorizedLineAmounts:packageLineAmounts,
  addons:(addons??[]).filter(row=>row.is_active&&row.customer_visible&&row.visibility==="public_future"&&!row.inventory_item_id).map(row=>({id:row.id,businessId,name:row.name,unitPriceCents:row.default_unit_price_cents,active:true,taxable:Boolean(row.is_taxable),taxCode:row.tax_code??null})),
  addonLines:input.addons,
  validatedDiscount:promo?.ok?promo:null,
  discountEligibleItemIds:promo?.ok?promo.eligibleItemIds:undefined,
  delivery:{feeCents:deliveryFeeCents,taxable:Boolean(delivery?.taxable)},
  tax:tax.settings,
  depositPercent:Number(settings?.rental_deposit_percent??0),
  customerTaxExempt:customer?.data?.tax_exempt===true,
  automaticTaxProvider:tax.provider,
  addonDefaultTaxCode:tax.defaultAddonTaxCode,
  deliveryDefaultTaxCode:tax.defaultDeliveryTaxCode,
  serviceDefaultTaxCode:tax.defaultServiceTaxCode,
  setup:await (async()=>{const {data:settings}=await db.from("rental_setup_service_settings").select("enabled,service_name,service_description,minimum_charge_cents,prices_by_category,product_overrides,taxable,tax_code").eq("business_id",businessId).maybeSingle();return {rule:settings?.enabled?{enabled:true,name:String(settings.service_name),description:settings.service_description??null,minimumChargeCents:Number(settings.minimum_charge_cents??0),pricesByCategory:settings.prices_by_category??{},productOverrides:settings.product_overrides??{}}:undefined,selectedProductIds:input.setupProductIds??[],taxable:settings?.taxable??null,taxCode:settings?.tax_code??null};})(),
 });
 return{availability,timezone:availability.timezone,quote,bundle:publicPackage?{id:publicPackage.card.id,name:publicPackage.card.name,priceCents:publicPackage.priceForDate(input.schedule.eventDate),weekdayPriceCents:publicPackage.card.weekdayCents,weekendPriceCents:publicPackage.card.weekendCents,lineAllocations:packageAllocations,bundleSnapshot:{id:publicPackage.card.id,name:publicPackage.card.name,description:publicPackage.card.description,weekdayPriceCents:publicPackage.card.weekdayCents,weekendPriceCents:publicPackage.card.weekendCents},selectionSnapshot:{items:effectiveItems,source:"mobile_assisted"}}:null,delivery,taxDisplayMode:tax.settings.displayMode};
}
