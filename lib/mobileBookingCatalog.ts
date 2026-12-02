import type {SupabaseClient} from "@supabase/supabase-js";

/** Tenant-scoped configured catalog metadata; it deliberately does not calculate availability. */
export async function loadMobileBookingCatalog(db:SupabaseClient,businessId:string){
 const [rentals,services,addons]=await Promise.all([
  db.from("inventory_items").select("id,name,category,daily_price_cents,stock_quantity,allow_quantity,image_url").eq("business_id",businessId).eq("active",true).order("name"),
  // `active` and `price_amount` are the service-catalog fields.  Do not use
  // `is_active` (which is not the web catalog's status field) or legacy
  // category/price projections that are absent from production.
  db.from("services").select("id,name,price_amount").eq("business_id",businessId).eq("active",true).eq("is_deleted",false).order("sort_order").order("name"),
  db.from("job_addon_catalog").select("id,name,description,default_unit_price_cents,max_customer_quantity,image_url").eq("business_id",businessId).eq("is_active",true).eq("customer_visible",true).eq("visibility","public_future").order("name"),
 ]);
 const failed=[
  ["mobile_catalog.inventory_items",rentals.error],
  ["mobile_catalog.services",services.error],
  ["mobile_catalog.job_addon_catalog",addons.error],
 ].find(([,error])=>error);
 if(failed){
  const [operation,error]=failed as [string,{code?:string}|null];
  // Keep database details out of logs while retaining the operation and the
  // PostgREST/Supabase error code needed to diagnose production failures.
  console.error("Mobile catalog database query failed",{operation,code:error?.code??"unknown"});
  throw new Error("Catalog is temporarily unavailable.");
 }
 return {rentals:(rentals.data??[]).map(item=>({id:item.id,name:item.name,category:item.category??null,priceCents:Number(item.daily_price_cents),stockQuantity:Number(item.stock_quantity),allowQuantity:Boolean(item.allow_quantity),imageUrl:item.image_url??null})),services:(services.data??[]).map(item=>({id:item.id,name:item.name,category:null,priceCents:Math.round(Number(item.price_amount??0)*100)})),addons:(addons.data??[]).map(item=>({id:item.id,name:item.name,description:item.description??null,priceCents:Number(item.default_unit_price_cents),maxQuantity:Number(item.max_customer_quantity),imageUrl:item.image_url??null}))};
}
