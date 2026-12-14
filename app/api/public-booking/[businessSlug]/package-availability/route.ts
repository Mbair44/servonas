import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {packagePreviewSchedule} from "@/lib/packageAvailability";
import {previewMobileRentalAvailability} from "@/lib/mobileRentalPreview";
import {summarizePackageAvailability} from "@/lib/packageAvailability";
import {eligibleSeasonalFurniturePackages,loadSeasonalFurnitureOffer,seasonalPackagePrice} from "@/lib/seasonalFurnitureOffer";

export async function GET(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const query=new URL(request.url).searchParams,id=query.get("id")??"";
 const send=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(!/^[a-z0-9-]{1,160}$/i.test(businessSlug)||!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
  return send({error:"Package not found."},404);
 let schedule;
 try{schedule=packagePreviewSchedule(query.get("start")??"",query.get("end")??"");}
 catch{return send({error:"Choose a valid rental start and end."},400);}
 try{
  const db=getSupabaseAdmin();
  if(!db)return send({error:"Availability is temporarily unavailable."},503);
  const settings=await loadPublicBookingSettings(businessSlug);
  if(!settings)return send({error:"Package not found."},404);
  const [pkg]=await loadPublicRentalPackages(db,settings.business_id,id);
  if(!pkg)return send({error:"Package not found."},404);
  const code=query.get("offer");
  if(code&&code!=="christmas")return send({error:"Seasonal package offer is unavailable."},409);
  const seasonalOffer=code?await loadSeasonalFurnitureOffer(db,settings.business_id,code,settings.timezone??"America/Phoenix"):null;
  if(code&&!seasonalOffer)return send({error:"Seasonal package offer is unavailable."},409);
  const seasonalSettings=seasonalOffer?await db.from("booking_settings").select("allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents").eq("business_id",settings.business_id).single():null;
  if(seasonalSettings?.error)return send({error:"Seasonal pricing settings could not be verified."},503);
  if(seasonalOffer){const {data:inventory,error}=await db.from("inventory_items").select("id,category").eq("business_id",settings.business_id).eq("active",true).in("id",pkg.items.map(item=>item.inventoryItemId));
   if(error||eligibleSeasonalFurniturePackages([pkg],inventory??[]).length!==1)return send({error:"Seasonal package offer is unavailable."},409);}
  const preview=await previewMobileRentalAvailability(db,settings.business_id,{items:pkg.items,schedule,seasonalOffer:seasonalOffer?.code},true);
  const summary=summarizePackageAvailability(preview.packageResources??[]);
  const priceCents=seasonalOffer?seasonalPackagePrice(pkg,seasonalOffer,schedule.eventDate,schedule.pickupDate,{standardRentalHours:24,allowMultiDay:Boolean(seasonalSettings?.data?.allow_multi_day_rentals),additionalDayPricingType:seasonalSettings?.data?.additional_day_pricing_type??"full_price",additionalDayDiscountPercent:Number(seasonalSettings?.data?.additional_day_discount_percent??0),additionalDayFlatRateCents:seasonalSettings?.data?.additional_day_flat_rate_cents==null?null:Number(seasonalSettings.data.additional_day_flat_rate_cents),maxRentalDays:null}).unitPriceCents:pkg.priceForDate(schedule.eventDate);
  return send({available:preview.conflicts.length?0:summary.available,capacity:summary.capacity,limiting:summary.limiting,timezone:preview.timezone,priceCents});
 }catch(error){
  if(error instanceof Error&&["Choose times that exist in the workspace timezone.","This seasonal rental period is unavailable.","Additional rental days are unavailable."].includes(error.message))return send({error:error.message},400);
  console.error("Public package availability request failed",{businessSlug,error});
  return send({error:"Availability is temporarily unavailable."},503);
 }
}
