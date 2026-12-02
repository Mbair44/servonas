import type { SupabaseClient } from "@supabase/supabase-js";
import { zonedDateTimeToUtc, weekdayForDate } from "./bookingTime.ts";
import { sharedInventoryCartConflict } from "./rentalSharedInventory.ts";
import { quoteRental } from "./rentalQuote.ts";
import { validateRentalPromo } from "./discounts.ts";
import { quoteBusinessDeliveryReadOnly } from "./deliveryQuote.ts";
import { loadAutomaticTaxPreviewConfiguration } from "./automaticTaxPreview.ts";
import { resolveGoogleAddress, verifyGooglePlace, type VerifiedGoogleAddress } from "./googleAddress.ts";
import { createHash } from "node:crypto";

type Selection = { inventoryItemId: string; quantity: number };
type Schedule = { eventDate: string; eventStartTime: string; pickupDate: string; pickupTime: string; deliveryDate?: string; deliveryTime?: string };
type Conflict = { code: "INVENTORY_UNAVAILABLE" | "SCHEDULING_RESTRICTED" | "BLACKOUT" | "INVALID_WINDOW"; inventoryItemId: string | null; message: string };
const activeStatuses=["pending_payment","paid","confirmed"];
const cents=(value:unknown)=>Number.isSafeInteger(Number(value))&&Number(value)>=0?Number(value):0;
export function mobileRentalQuoteFingerprint(result:any){return createHash("sha256").update(JSON.stringify({timezone:result.timezone,availability:result.availability.availability,lines:result.quote.lines,addons:result.quote.addons,subtotalCents:result.quote.subtotalCents,discountCents:result.quote.discountCents,deliveryFeeCents:result.quote.deliveryFeeCents,taxCents:result.quote.taxCents,totalCents:result.quote.totalCents,depositCents:result.quote.depositCents,taxDisplayMode:result.taxDisplayMode,delivery:result.delivery?{feeCents:result.delivery.feeCents,distanceMiles:result.delivery.distanceMiles}:null})).digest("hex");}

export type MobileRentalAvailability = { timezone:string; available:boolean; conflicts:Conflict[]; availability:Array<{inventoryItemId:string;requestedQuantity:number;availableQuantity:number}> };

/**
 * The mobile version of the public rental availability read path. It reads the
 * same reservations, amendment holds, inventory requirements, blackouts, and
 * booking hours, but neither creates a reservation nor changes a hold.
 */
export async function previewMobileRentalAvailability(db:SupabaseClient,businessId:string,input:{items:Selection[];schedule:Schedule}):Promise<MobileRentalAvailability>{
 const [{data:business,error:businessError},{data:settings,error:settingsError},{data:hours,error:hoursError}]=await Promise.all([
  db.from("businesses").select("id,timezone,industry_profile").eq("id",businessId).maybeSingle(),
  db.from("booking_settings").select("timezone,buffer_minutes").eq("business_id",businessId).maybeSingle(),
  db.from("booking_availability").select("weekday,start_time,end_time").eq("business_id",businessId).eq("active",true),
 ]);
 if(businessError||settingsError||hoursError||!business)throw new Error("Rental availability is unavailable.");
 if(business.industry_profile!=="party_rental")throw new Error("Rental booking is not enabled for this workspace.");
 const timezone=settings?.timezone??business.timezone, buffer=Math.max(0,Number(settings?.buffer_minutes??0));
 const startsAt=zonedDateTimeToUtc(input.schedule.eventDate,input.schedule.eventStartTime,timezone),endsAt=zonedDateTimeToUtc(input.schedule.pickupDate,input.schedule.pickupTime,timezone);
 if(endsAt<=startsAt)return{timezone,available:false,conflicts:[{code:"INVALID_WINDOW",inventoryItemId:null,message:"Choose a pickup time after the event start."}],availability:[]};
 const ids=[...new Set(input.items.map(item=>item.inventoryItemId))];
 const [{data:listings,error:listingsError},{data:requirements,error:requirementsError},{data:blackouts,error:blackoutError}]=await Promise.all([
  db.from("inventory_items").select("id,name,stock_quantity,allow_quantity,active").eq("business_id",businessId).in("id",ids),
  db.from("rental_listing_inventory_requirements").select("listing_inventory_item_id,resource_inventory_item_id,quantity_required").eq("business_id",businessId).in("listing_inventory_item_id",ids),
  db.from("booking_blackouts").select("starts_at,ends_at").eq("business_id",businessId).lt("starts_at",endsAt.toISOString()).gt("ends_at",startsAt.toISOString()),
 ]);
 if(listingsError||requirementsError||blackoutError)throw new Error("Rental availability is unavailable.");
 const listingById=new Map((listings??[]).filter((row:any)=>row.active).map((row:any)=>[row.id,row]));
 const requirementsByListing=new Map<string,Array<{inventoryItemId:string;quantityRequired:number}>>();
 for(const row of requirements??[])(requirementsByListing.get(row.listing_inventory_item_id)??requirementsByListing.set(row.listing_inventory_item_id,[]).get(row.listing_inventory_item_id)!).push({inventoryItemId:row.resource_inventory_item_id,quantityRequired:Math.max(1,Number(row.quantity_required))});
 const normalized=new Map<string,number>();for(const item of input.items)normalized.set(item.inventoryItemId,(normalized.get(item.inventoryItemId)??0)+item.quantity);
 const selected=[...normalized].map(([id,quantity])=>({id,name:listingById.get(id)?.name??"Rental",required_inventory:requirementsByListing.get(id)??[{inventoryItemId:id,quantityRequired:1}],quantity}));
 const conflicts:Conflict[]=[];
 for(const item of selected){const listing=listingById.get(item.id);if(!listing||item.quantity>(listing.allow_quantity?Number(listing.stock_quantity):Math.min(1,Number(listing.stock_quantity))))conflicts.push({code:"INVENTORY_UNAVAILABLE",inventoryItemId:item.id,message:"A selected rental is unavailable."});}
 const shared=sharedInventoryCartConflict(selected, Object.fromEntries(selected.map(item=>[item.id,item.quantity])));if(shared)conflicts.push({code:"INVENTORY_UNAVAILABLE",inventoryItemId:null,message:"These rentals use shared equipment and cannot be booked together."});
 const weekday=weekdayForDate(input.schedule.eventDate),onSchedule=(hours??[]).some((row:any)=>Number(row.weekday)===weekday&&input.schedule.eventStartTime>=String(row.start_time).slice(0,5)&&input.schedule.eventStartTime<=String(row.end_time).slice(0,5));
 if(!onSchedule)conflicts.push({code:"SCHEDULING_RESTRICTED",inventoryItemId:null,message:"Choose an event start time within the business’s available hours."});
 if((blackouts??[]).length)conflicts.push({code:"BLACKOUT",inventoryItemId:null,message:"The selected rental time is blocked."});
 const resourceIds=[...new Set(selected.flatMap(item=>item.required_inventory.map(requirement=>requirement.inventoryItemId)))];
 const queryStart=new Date(startsAt.getTime()-buffer*60_000).toISOString(),queryEnd=new Date(endsAt.getTime()+buffer*60_000).toISOString();
 const [{data:resources,error:resourcesError},{data:reservations,error:reservationError},{data:holds,error:holdError},{data:blockedDates,error:blockedDatesError}]=await Promise.all([
  resourceIds.length?db.from("inventory_items").select("id,stock_quantity,active").eq("business_id",businessId).in("id",resourceIds):Promise.resolve({data:[],error:null}),
  resourceIds.length?db.from("booking_inventory_reservations").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,bookings!inner(status)").eq("business_id",businessId).in("resource_inventory_item_id",resourceIds).in("bookings.status",activeStatuses).lt("rental_starts_at",queryEnd).gt("rental_ends_at",queryStart):Promise.resolve({data:[],error:null}),
  resourceIds.length?db.from("booking_amendment_inventory_holds").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,booking_amendments!inner(status,expires_at)").eq("business_id",businessId).in("resource_inventory_item_id",resourceIds).in("booking_amendments.status",["pending_payment","payment_processing"]).gt("booking_amendments.expires_at",new Date().toISOString()).lt("rental_starts_at",queryEnd).gt("rental_ends_at",queryStart):Promise.resolve({data:[],error:null}),
  resourceIds.length?db.from("blocked_dates").select("inventory_item_id").eq("business_id",businessId).in("inventory_item_id",resourceIds).gte("blocked_date",input.schedule.eventDate).lte("blocked_date",input.schedule.pickupDate):Promise.resolve({data:[],error:null}),
 ]);
 if(resourcesError||reservationError||holdError||blockedDatesError)throw new Error("Rental availability is unavailable.");
 const capacity=new Map((resources??[]).filter((row:any)=>row.active).map((row:any)=>[row.id,Number(row.stock_quantity)]));
 const blockedResources=new Set((blockedDates??[]).map((row:any)=>row.inventory_item_id));
 const used=new Map<string,number>();for(const row of [...(reservations??[]),...(holds??[])] as any[]){const start=new Date(row.rental_starts_at),end=new Date(row.rental_ends_at);if(start<endsAt&&end>startsAt)used.set(row.resource_inventory_item_id,(used.get(row.resource_inventory_item_id)??0)+Number(row.quantity??0));}
 const availability=selected.map(item=>{const itemBlocked=item.required_inventory.some(requirement=>blockedResources.has(requirement.inventoryItemId));const availableQuantity=itemBlocked?0:Math.max(0,Math.min(...item.required_inventory.map(requirement=>Math.floor(Math.max(0,(capacity.get(requirement.inventoryItemId)??0)-(used.get(requirement.inventoryItemId)??0))/requirement.quantityRequired))));if(itemBlocked)conflicts.push({code:"BLACKOUT",inventoryItemId:item.id,message:"A selected rental is blocked for that date."});else if(availableQuantity<item.quantity)conflicts.push({code:"INVENTORY_UNAVAILABLE",inventoryItemId:item.id,message:"The selected rental quantity is unavailable for that time."});return{inventoryItemId:item.id,requestedQuantity:item.quantity,availableQuantity};});
 return{timezone,available:conflicts.length===0,conflicts,availability};
}

async function verifiedDelivery(input:{placeId?:string;address?:{line1:string;city:string;state:string;postalCode:string;country:string}}):Promise<VerifiedGoogleAddress>{
 if(input.placeId){const result=await verifyGooglePlace(input.placeId);if(result)return result;}
 if(input.address){const result=await resolveGoogleAddress({line1:input.address.line1,city:input.address.city,region:input.address.state,postalCode:input.address.postalCode,countryCode:input.address.country});if(result.status==="verified"&&result.normalizedAddress&&result.formattedAddress)return{formattedAddress:result.formattedAddress,streetAddress:result.normalizedAddress.line1??"",unit:result.normalizedAddress.line2??"",city:result.normalizedAddress.city??"",state:result.normalizedAddress.region??"",postalCode:result.normalizedAddress.postalCode??"",country:result.normalizedAddress.countryCode??"US",latitude:result.coordinates?.latitude??null,longitude:result.coordinates?.longitude??null};}
 throw new Error("Delivery address could not be verified.");
}

export async function previewMobileRentalQuote(db:SupabaseClient,businessId:string,input:{items:Selection[];addons:Array<{addonId:string;quantity:number}>;schedule:Schedule;promoCode?:string;customerId?:string;customerTaxExempt?:boolean;delivery?:{placeId?:string;address?:{line1:string;city:string;state:string;postalCode:string;country:string}};authorizedUnitPriceOverrides?:Array<{inventoryItemId:string;unitPriceCents:number}>},staffPricingOverrideAuthorized:boolean){
 const availability=await previewMobileRentalAvailability(db,businessId,input);if(!availability.available)throw new Error(availability.conflicts[0]?.message??"The requested rentals are unavailable.");
 const ids=[...new Set(input.items.map(item=>item.inventoryItemId))],addonIds=[...new Set(input.addons.map(addon=>addon.addonId))];
 const [{data:inventory,error:inventoryError},{data:addons,error:addonError},{data:settings,error:settingsError}]=await Promise.all([
  db.from("inventory_items").select("id,name,daily_price_cents,stock_quantity,allow_quantity,active,is_taxable,tax_code").eq("business_id",businessId).in("id",ids),
  addonIds.length?db.from("job_addon_catalog").select("id,name,default_unit_price_cents,is_taxable,is_active,customer_visible,visibility").eq("business_id",businessId).in("id",addonIds):Promise.resolve({data:[],error:null}),
  db.from("booking_settings").select("timezone,rental_deposit_percent").eq("business_id",businessId).maybeSingle(),
 ]);if(inventoryError||addonError||settingsError)throw new Error("Rental quote is unavailable.");
 const overrides=new Map((input.authorizedUnitPriceOverrides??[]).map(item=>[item.inventoryItemId,item.unitPriceCents]));if(overrides.size&&!staffPricingOverrideAuthorized)throw new Error("A staff pricing override is not authorized.");
 const verifiedAddress=input.delivery?await verifiedDelivery(input.delivery):null;
 const delivery=verifiedAddress?await quoteBusinessDeliveryReadOnly(db,businessId,verifiedAddress):null;if(delivery&&!delivery.eligible&&!delivery.requiresQuote)throw new Error("Delivery is outside the service area.");
 const deliveryFeeCents=delivery?.feeCents??0;
 const promo=input.promoCode?await validateRentalPromo(db,{businessId,code:input.promoCode,items:input.items.map(item=>({id:item.inventoryItemId,quantity:item.quantity,unitPriceCents:Number((inventory??[]).find((row:any)=>row.id===item.inventoryItemId)?.daily_price_cents??0)})),customerId:input.customerId,deliveryFeeCents}):null;if(promo&&!promo.ok&&promo.reason!=="below_minimum")throw new Error(promo.error);
 const taxAddress=verifiedAddress?{line1:verifiedAddress.streetAddress,city:verifiedAddress.city,state:verifiedAddress.state,postal_code:verifiedAddress.postalCode,country:verifiedAddress.country}:{line1:"Tax preview",city:"Tax preview",state:"AZ",postal_code:"00000",country:"US"};
 const tax=await loadAutomaticTaxPreviewConfiguration(db as any,businessId,taxAddress);
 const customer=input.customerId?await db.from("customers").select("tax_exempt").eq("business_id",businessId).eq("id",input.customerId).eq("is_deleted",false).maybeSingle():{data:null,error:null};if(customer.error)throw new Error("Customer tax status could not be verified.");
 const quote=await quoteRental({businessId,items:(inventory??[]).map((row:any)=>({id:row.id,businessId,name:row.name,dailyPriceCents:cents(row.daily_price_cents),stockQuantity:Number(row.stock_quantity),allowQuantity:Boolean(row.allow_quantity),active:Boolean(row.active),taxable:Boolean(row.is_taxable??tax.settings.defaultInvoiceItemTaxable),taxCode:row.tax_code??null})),lines:input.items.map(item=>({inventoryItemId:item.inventoryItemId,quantity:item.quantity,authorizedUnitPriceCents:overrides.get(item.inventoryItemId)})),addons:(addons??[]).filter((row:any)=>row.is_active&&row.customer_visible&&row.visibility==="public_future").map((row:any)=>({id:row.id,businessId,name:row.name,unitPriceCents:cents(row.default_unit_price_cents),active:true,taxable:Boolean(row.is_taxable)})),addonLines:input.addons.map(item=>({addonId:item.addonId,quantity:item.quantity})),discount:promo?.ok?await (async()=>{const {data}=await db.from("discounts").select("*").eq("business_id",businessId).eq("normalized_code",input.promoCode!.trim().toUpperCase()).maybeSingle();return data as any;})():null,delivery:{feeCents:deliveryFeeCents,taxable:Boolean(delivery?.taxable)},tax:tax.settings,depositPercent:Number(settings?.rental_deposit_percent??0),customerTaxExempt:Boolean(customer.data?.tax_exempt),automaticTaxProvider:tax.provider,staffPricingOverrideAuthorized});
 return{availability,timezone:availability.timezone,quote,delivery,taxDisplayMode:tax.settings.displayMode};
}
