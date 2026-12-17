import type {SupabaseClient} from "@supabase/supabase-js";
import {applyRentalOfferPrice,rentalOfferPricingContext} from "./thanksgivingRentalOffer.ts";
import {dateInTimeZone} from "./bookingTime.ts";
import {calculateRentalCalendarDays,resolveRentalPricingRules,resolveRentalDurationRules,rentalDurationAdjustment,type RentalDatePrice,type AdditionalDayPricingType,type RentalPricingRules} from "./rentalPricing.ts";

export function rentalPricingDate(value:string|Date,timeZone:string){
 if(value instanceof Date)return dateInTimeZone(value,timeZone);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(`${value}T12:00:00Z`))||new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)!==value)throw new Error("Choose a valid rental date.");
 // Validate timezone while preserving a date already selected on the business's calendar.
 new Intl.DateTimeFormat("en-US",{timeZone}).format(new Date(`${value}T12:00:00Z`));
 return value;
}
export async function resolveRentalDatePrice(db:SupabaseClient,input:{businessId:string;rentalItemId:string;rentalDate:string|Date;timeZone:string}):Promise<RentalDatePrice>{
 const rentalDate=rentalPricingDate(input.rentalDate,input.timeZone);
 const {data,error}=await db.rpc("resolve_rental_date_price",{p_business_id:input.businessId,p_rental_item_id:input.rentalItemId,p_rental_date:rentalDate});
 if(error||!data)throw new Error(error?.message||"Rental pricing is unavailable. Please retry.");
 if(!Number.isSafeInteger(data.originalBasePriceCents)||!Number.isSafeInteger(data.dateAdjustedBasePriceCents)||data.dateAdjustedBasePriceCents<0||data.rentalDate!==rentalDate)throw new Error("The rental pricing response is invalid.");
 return data as RentalDatePrice;
}
/** Canonical server preview entrypoint; also available to future public/admin UI. */
export async function resolveRentalItemPrice(db:SupabaseClient,input:{businessId:string;rentalItemId:string;rentalDate:string|Date;rentalEndDate?:string|Date;additionalHours?:number;overnight?:boolean;pricingRulesOverride?:RentalPricingRules;offer?:unknown}){
 const [{data:item,error:itemError},{data:settings,error:settingsError}]=await Promise.all([
  db.from("inventory_items").select("*").eq("id",input.rentalItemId).eq("business_id",input.businessId).eq("active",true).maybeSingle(),
  db.from("booking_settings").select("*").eq("business_id",input.businessId).maybeSingle(),
 ]);
 if(itemError||settingsError||!item||!settings)throw new Error("Rental pricing is unavailable for this item.");
 const timeZone=settings.timezone??"America/Phoenix",rentalDate=rentalPricingDate(input.rentalDate,timeZone),endDate=rentalPricingDate(input.rentalEndDate??input.rentalDate,timeZone);
 const offer=rentalOfferPricingContext({offer:input.offer,businessId:input.businessId,rentalDate,rentalEndDate:endDate,item});
 const datePrice=await resolveRentalDatePrice(db,{...input,rentalDate:offer?.pricingDate??rentalDate,timeZone});
 return calculateResolvedRentalItemPrice({item,settings,datePrice,rentalDate,endDate,offer,additionalHours:input.additionalHours,overnight:input.overnight,pricingRulesOverride:input.pricingRulesOverride});

}

/** Apply the same duration and offer rules to a canonical database price. */
export function calculateResolvedRentalItemPrice(input:{
 item:any;settings:any;datePrice:RentalDatePrice;rentalDate:string;endDate:string;
 offer:ReturnType<typeof rentalOfferPricingContext>;additionalHours?:number;overnight?:boolean;pricingRulesOverride?:RentalPricingRules;
}){
 const {item,settings,datePrice,rentalDate,endDate,offer}=input;
 const rules=input.pricingRulesOverride??resolveRentalPricingRules({standardRentalHours:Number(settings.standard_rental_hours??24),allowMultiDay:Boolean(settings.allow_multi_day_rentals),additionalDayPricingType:(settings.additional_day_pricing_type??"full_price") as AdditionalDayPricingType,additionalDayDiscountPercent:Number(settings.additional_day_discount_percent??0),additionalDayFlatRateCents:settings.additional_day_flat_rate_cents,maxRentalDays:settings.max_rental_days},item);
 const price=applyRentalOfferPrice(datePrice,calculateRentalCalendarDays(rentalDate,endDate),rules,offer);
 const hours=input.additionalHours??0;if(!Number.isInteger(hours)||hours<0||hours>168)throw new Error("Choose valid additional rental hours.");
 const duration=rentalDurationAdjustment(resolveRentalDurationRules({standardRentalHours:rules.standardRentalHours,allowExtendedRental:Boolean(settings.allow_extended_rental),additionalHourPriceCents:Number(settings.additional_hour_price_cents??0),overnightAvailable:Boolean(settings.overnight_available),overnightPriceCents:Number(settings.overnight_price_cents??0)},item),hours,input.overnight===true);
 return {...price,...duration,rules,item,multiDayAdjustmentCents:price.totalUnitPriceCents-price.dateAdjustedBasePriceCents,finalRentalPriceCents:price.totalUnitPriceCents+duration.durationAdjustmentCents};
}

/** Batch canonical date pricing for server checkout. The old RPC remains a
 * compatibility path until the additive migration is deployed. */
export async function resolveRentalDatePrices(db:SupabaseClient,input:{
 businessId:string;rentalItemIds:string[];rentalDate:string|Date;timeZone:string;
}):Promise<Map<string,RentalDatePrice>>{
 const date=rentalPricingDate(input.rentalDate,input.timeZone);
 const ids=[...new Set(input.rentalItemIds)],result=new Map<string,RentalDatePrice>();
 for(let start=0;start<ids.length;start+=50){
  const chunk=ids.slice(start,start+50);
  const {data,error}=await db.rpc("resolve_rental_date_prices",{p_business_id:input.businessId,p_rental_item_ids:chunk,p_rental_date:date});
  if(error?.code==="PGRST202"){
   const rows=await Promise.all(chunk.map(async id=>[id,await resolveRentalDatePrice(db,{...input,rentalItemId:id,rentalDate:date})] as const));
   for(const [id,price] of rows)result.set(id,price);
   continue;
  }
  if(error||!Array.isArray(data))throw new Error("Rental pricing is unavailable.");
  for(const row of data as Array<{rentalItemId:string;price:RentalDatePrice}>){
   const price=row.price;
   if(!chunk.includes(row.rentalItemId)||result.has(row.rentalItemId)||!price||
    !Number.isSafeInteger(price.originalBasePriceCents)||price.originalBasePriceCents<0||
    !Number.isSafeInteger(price.dateAdjustedBasePriceCents)||price.dateAdjustedBasePriceCents<0||price.rentalDate!==date)
    throw new Error("The rental pricing response is invalid.");
   result.set(row.rentalItemId,price);
  }
  if(chunk.some(id=>!result.has(id)))throw new Error("Rental pricing is unavailable.");
 }
 return result;
}

export async function resolveRentalItemPrices(db:SupabaseClient,input:{
 businessId:string;rentalItemIds:string[];rentalDate:string;rentalEndDate:string;
}){
 const ids=[...new Set(input.rentalItemIds)];
 const [{data:items,error:itemError},{data:settings,error:settingsError}]=await Promise.all([
  db.from("inventory_items").select("*").eq("business_id",input.businessId).eq("active",true).in("id",ids),
  db.from("booking_settings").select("*").eq("business_id",input.businessId).maybeSingle(),
 ]);
 if(itemError||settingsError||!settings||!items||items.length!==ids.length)throw new Error("Rental pricing is unavailable for this item.");
 const timeZone=settings.timezone??"America/Phoenix";
 const rentalDate=rentalPricingDate(input.rentalDate,timeZone),endDate=rentalPricingDate(input.rentalEndDate,timeZone);
 const groups=new Map<string,Array<{item:typeof items[number];offer:ReturnType<typeof rentalOfferPricingContext>}>>();
 for(const item of items){
  const offer=rentalOfferPricingContext({businessId:input.businessId,rentalDate,rentalEndDate:endDate,item});
  const date=offer?.pricingDate??rentalDate;
  groups.set(date,[...(groups.get(date)??[]),{item,offer}]);
 }
 const result=new Map<string,ReturnType<typeof calculateResolvedRentalItemPrice>>();
 await Promise.all([...groups].map(async ([date,group])=>{
  const prices=await resolveRentalDatePrices(db,{businessId:input.businessId,rentalItemIds:group.map(row=>row.item.id),rentalDate:date,timeZone});
  for(const {item,offer} of group)result.set(item.id,calculateResolvedRentalItemPrice({item,settings,datePrice:prices.get(item.id)!,rentalDate,endDate,offer}));
 }));
 return result;
}
