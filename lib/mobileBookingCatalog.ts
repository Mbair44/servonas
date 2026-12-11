import type {SupabaseClient} from "@supabase/supabase-js";
import {loadPublicRentalPackages} from "./publicRentalPackages";

/** Tenant-scoped configured catalog metadata; it deliberately does not calculate availability. */
export async function loadMobileBookingCatalog(db:SupabaseClient,businessId:string){
 const [rentals,services,addons,setupSettings,packages]=await Promise.all([
  db.from("inventory_items").select("id,name,category,daily_price_cents,stock_quantity,allow_quantity,image_url").eq("business_id",businessId).eq("active",true).order("name"),
  // `active` and `price_amount` are the service-catalog fields.  Do not use
  // `is_active` (which is not the web catalog's status field) or legacy
  // category/price projections that are absent from production.
  db.from("services").select("id,name,price_amount").eq("business_id",businessId).eq("active",true).eq("is_deleted",false).order("sort_order").order("name"),
  db.from("job_addon_catalog").select("id,name,description,default_unit_price_cents,max_customer_quantity,image_url").eq("business_id",businessId).eq("is_active",true).eq("customer_visible",true).eq("visibility","public_future").order("name"),
  db.from("rental_setup_service_settings").select("enabled,minimum_charge_cents,prices_by_category,product_overrides").eq("business_id",businessId).maybeSingle(),
  loadPublicRentalPackages(db,businessId),
 ]);
 const failed=[
  ["mobile_catalog.inventory_items",rentals.error],
  ["mobile_catalog.services",services.error],
  ["mobile_catalog.job_addon_catalog",addons.error],
  ["mobile_catalog.setup_settings",setupSettings.error],
 ].find(([,error])=>error);
 if(failed){
  const [operation,error]=failed as [string,{code?:string}|null];
  // Keep database details out of logs while retaining the operation and the
  // PostgREST/Supabase error code needed to diagnose production failures.
  console.error("Mobile catalog database query failed",{operation,code:error?.code??"unknown"});
  throw new Error("Catalog is temporarily unavailable.");
 }
 const setup=setupSettings.data;
 const prices=(setup?.prices_by_category??{}) as Record<string,unknown>;
 const overrides=(setup?.product_overrides??{}) as Record<string,unknown>;
 return {rentals:(rentals.data??[]).map(item=>{const hasOverride=Object.prototype.hasOwnProperty.call(overrides,item.id);const rawRate=hasOverride?overrides[item.id]:prices[String(item.category??"")];const eligible=Boolean(setup?.enabled)&&rawRate!==undefined;const unitRate=rawRate===null||rawRate===undefined?0:Number(rawRate);return {id:item.id,name:item.name,category:item.category??null,priceCents:Number(item.daily_price_cents),stockQuantity:Number(item.stock_quantity),allowQuantity:Boolean(item.allow_quantity),imageUrl:item.image_url??null,setup:{eligible,unitRateCents:eligible?Math.max(0,unitRate):0,pricingSource:hasOverride?"product_override" as const:"category" as const,complimentary:eligible&&unitRate===0,minimumChargeCents:eligible?Number(setup?.minimum_charge_cents??0):0}};}),packages:packages.map(pkg=>({id:pkg.card.id,name:pkg.card.name,description:pkg.card.description,weekdayPriceCents:pkg.card.weekdayCents,weekendPriceCents:pkg.card.weekendCents,items:pkg.items})),services:(services.data??[]).map(item=>({id:item.id,name:item.name,category:null,priceCents:Math.round(Number(item.price_amount??0)*100)})),addons:(addons.data??[]).map(item=>({id:item.id,name:item.name,description:item.description??null,priceCents:Number(item.default_unit_price_cents),maxQuantity:Number(item.max_customer_quantity),imageUrl:item.image_url??null}))};
}
