import type {SupabaseClient} from "@supabase/supabase-js";
import {calculateRentalCalendarDays,calculateRentalUnitPrice,type RentalPricingRules} from "./rentalPricing";
import {isStandaloneFurnitureCategory} from "./standaloneFurnitureEligibility";
import {dateInTimeZone} from "./bookingTime";
import type {loadPublicRentalPackages} from "./publicRentalPackages";

export type SeasonalFurnitureOffer={
 id:string;code:string;businessId:string;deliveryDate:string;pickupDate:string;pricingDate:string;
 bookingClosesOn:string;includedDays:number;
};
type Package=Awaited<ReturnType<typeof loadPublicRentalPackages>>[number];
type InventoryCategory={id:string;category:string|null};

export async function loadSeasonalFurnitureOffer(db:SupabaseClient,businessId:string,code:string,timezone:string,now=new Date()):Promise<SeasonalFurnitureOffer|null>{
 if(!/^[a-z0-9-]{2,80}$/.test(code))return null;
 const {data,error}=await db.from("seasonal_furniture_offers")
  .select("id,code,business_id,delivery_date,pickup_date,pricing_date,booking_closes_on,included_days,active")
  .eq("business_id",businessId).eq("code",code).eq("active",true).maybeSingle();
 if(error){if(["42P01","PGRST205"].includes(error.code??""))return null;throw error;}
 if(!data||data.business_id!==businessId)return null;
 const offer={id:String(data.id),code:String(data.code),businessId,deliveryDate:String(data.delivery_date),pickupDate:String(data.pickup_date),pricingDate:String(data.pricing_date),bookingClosesOn:String(data.booking_closes_on),includedDays:Number(data.included_days)};
 if(!Number.isInteger(offer.includedDays)||offer.includedDays!==calculateRentalCalendarDays(offer.deliveryDate,offer.pickupDate))return null;
 const today=dateInTimeZone(now,timezone);
 return today<=offer.bookingClosesOn?offer:null;
}

export function eligibleSeasonalFurniturePackages(packages:Package[],inventory:InventoryCategory[]){
 const byId=new Map(inventory.map(item=>[item.id,item]));
 return packages.filter(pkg=>pkg.items.length>0&&pkg.items.every(component=>{
  const item=byId.get(component.inventoryItemId);
  return item&&isStandaloneFurnitureCategory(item.category);
 }));
}

export function seasonalPackagePrice(pkg:Package,offer:SeasonalFurnitureOffer,start:string,end:string,rules:RentalPricingRules){
 if(start!==offer.deliveryDate||end<offer.pickupDate)throw Error("This seasonal rental period is unavailable.");
 const rentalDays=calculateRentalCalendarDays(offer.deliveryDate,end);
 if(rentalDays>31)throw Error("This seasonal rental period is unavailable.");
 const extraDays=rentalDays-offer.includedDays;
 if(extraDays>0&&!rules.allowMultiDay)throw Error("Additional rental days are unavailable.");
 const basePriceCents=pkg.priceForDate(offer.pricingDate);
 const price=calculateRentalUnitPrice(basePriceCents,1+extraDays,{...rules,maxRentalDays:null});
 return {unitPriceCents:price.totalUnitPriceCents,basePriceCents,additionalDayUnitPriceCents:price.additionalDayUnitPriceCents,extraDays};
}
