import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicRentalPackages,publicPackageSavings} from "@/lib/publicRentalPackages";
import {packagePreviewSchedule} from "@/lib/packageAvailability";
import {previewMobileRentalAvailability} from "@/lib/mobileRentalPreview";
import {mixedCartEquipment,mixedCartSubtotals,mixedResourceShortfalls,parseRentalSelections,type CartPreviewLine,type MixedRentalCartPreview} from "@/lib/mixedRentalCart";
import {resolveRentalItemPrice} from "@/lib/rentalDatePricing";
import {loadElectricalSnapshot,publicElectricalSnapshot} from "@/lib/electricalConfiguration";
import {eligibleCustomerAddons} from "@/lib/customerAddonEligibility";
import {validateRentalPromo} from "@/lib/discounts";
import {eligibleSeasonalFurniturePackages,loadSeasonalFurnitureOffer,seasonalPackagePrice} from "@/lib/seasonalFurnitureOffer";

const send=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

/** Read-only cart projection. The browser supplies IDs and quantities only. */
export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 if(!/^[a-z0-9-]{1,160}$/i.test(businessSlug))return send({error:"Booking page not found."},404);
 let body,selections,schedule;
 try{
  const raw=await request.text();
  if(raw.length>10000)throw Error("Cart request is too large.");
  body=JSON.parse(raw);
  selections=parseRentalSelections(body.selections);
  schedule=packagePreviewSchedule(body.start,body.end);
 }catch(error){return send({error:error instanceof Error?error.message:"Check your cart and rental dates."},400);}
 if(body.offer&&body.offer!=="christmas")return send({error:"Special-offer package checkout is unavailable."},409);
 if(body.offer&&selections.some(line=>line.kind==="rental"))return send({error:"Seasonal mixed carts are unavailable."},409);
 if(!body.offer&&schedule.eventDate!==schedule.pickupDate)return send({error:"Online booking is available for one rental day. Call or text the business for a multi-day rental."},400);
 const packageIds=selections.filter(line=>line.kind==="package").map(line=>line.id);
 if(!packageIds.length)return send({error:"Choose a package to preview a mixed cart."},400);
 try{
  const db=getSupabaseAdmin();
  if(!db)return send({error:"Cart preview is temporarily unavailable."},503);
  const settings=await loadPublicBookingSettings(businessSlug);
  if(!settings)return send({error:"Booking page not found."},404);
  const businessId=settings.business_id;
  const seasonalOffer=body.offer?await loadSeasonalFurnitureOffer(db,businessId,body.offer,settings.timezone??"America/Phoenix"):null;
  if(body.offer&&!seasonalOffer)return send({error:"This seasonal package offer is unavailable."},409);
  const seasonalSettings=seasonalOffer?await db.from("booking_settings").select("allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents").eq("business_id",businessId).single():null;
  if(seasonalSettings?.error)return send({error:"Seasonal pricing settings could not be verified."},503);
  const packages=new Map((await loadPublicRentalPackages(db,businessId,packageIds)).map(pkg=>[pkg.card.id,pkg]));
  if(packages.size!==packageIds.length)return send({error:"A package in your cart is no longer available. Remove it to continue."},409);
  const equipment=mixedCartEquipment(selections,new Map([...packages].map(([id,pkg])=>[id,pkg.items])));
  if(seasonalOffer){
   const {data:inventory,error}=await db.from("inventory_items").select("id,category").eq("business_id",businessId).eq("active",true).in("id",equipment.map(item=>item.inventoryItemId));
   if(error||eligibleSeasonalFurniturePackages([...packages.values()],inventory??[]).length!==packages.size)return send({error:"A selected package is not eligible for this seasonal offer."},409);
  }
  const preview=await previewMobileRentalAvailability(db,businessId,{items:equipment,schedule,seasonalOffer:seasonalOffer?.code},true);
  const issues=[...new Set(preview.conflicts.map(conflict=>conflict.message))];
  issues.push(...mixedResourceShortfalls(preview.packageResources??[]));
  if(!preview.packageResources?.length&&issues.length===0)issues.push("Equipment availability could not be verified.");
  const {eventDate:rentalDate,pickupDate:rentalEndDate}=schedule;
  const directIds=new Set(selections.filter(line=>line.kind==="rental").map(line=>line.id));
  const prices=new Map(await Promise.all(equipment.map(async ({inventoryItemId})=>{
   const usedInPackage=[...packages.values()].some(pkg=>pkg.items.some(item=>item.inventoryItemId===inventoryItemId));
   const input={businessId,rentalItemId:inventoryItemId,rentalDate:seasonalOffer?.pricingDate??rentalDate,rentalEndDate:seasonalOffer?.pricingDate??rentalEndDate};
   const price=await resolveRentalItemPrice(db,{...input,offer:directIds.has(inventoryItemId)?body.offer:undefined});
   const individual=!seasonalOffer&&usedInPackage&&price.rentalDate!==rentalDate
    ? (await resolveRentalItemPrice(db,input)).finalRentalPriceCents
    : price.finalRentalPriceCents;
   return [inventoryItemId,{name:String(price.item.name),individual,direct:price.finalRentalPriceCents}] as const;
  })));
  const electrical=publicElectricalSnapshot(await loadElectricalSnapshot(db,businessId,equipment));
  const addons=await eligibleCustomerAddons(db,{businessId,powerState:electrical.state,rentalItemIds:equipment.map(item=>item.inventoryItemId),date:rentalDate,endDate:rentalEndDate,startTime:schedule.eventStartTime,endTime:schedule.pickupTime,equipment,allowGenerator:true,generatorQuantities:Object.fromEntries(selections.filter(l=>l.kind==="addon").map(l=>[l.id,l.quantity]))});
  const lines:CartPreviewLine[]=[];
  for(const line of selections){
   if(line.kind==="addon"){
    const addon=addons.find((entry:{id:string})=>entry.id===line.id);
    if(!addon||line.quantity>Math.max(1,Number(addon.max_customer_quantity??1))){
     issues.push("An add-on is unavailable at the selected quantity. Update or remove it.");
     continue;
    }
    const unitPriceCents=Number(addon.default_unit_price_cents);
    lines.push({...line,name:addon.name,unitPriceCents,subtotalCents:unitPriceCents*line.quantity});
   }else if(line.kind==="package"){
    const pkg=packages.get(line.id)!;
    const unitPriceCents=seasonalOffer?seasonalPackagePrice(pkg,seasonalOffer,rentalDate,rentalEndDate,{standardRentalHours:24,allowMultiDay:Boolean(seasonalSettings?.data?.allow_multi_day_rentals),additionalDayPricingType:seasonalSettings?.data?.additional_day_pricing_type??"full_price",additionalDayDiscountPercent:Number(seasonalSettings?.data?.additional_day_discount_percent??0),additionalDayFlatRateCents:seasonalSettings?.data?.additional_day_flat_rate_cents==null?null:Number(seasonalSettings.data.additional_day_flat_rate_cents),maxRentalDays:null}).unitPriceCents:pkg.priceForDate(rentalDate);
    const individual=pkg.items.reduce((sum,item)=>sum+prices.get(item.inventoryItemId)!.individual*item.quantity,0);
    lines.push({...line,name:pkg.card.name,unitPriceCents,subtotalCents:unitPriceCents*line.quantity,savingsCents:publicPackageSavings(individual,unitPriceCents)});
   }else{
    const price=prices.get(line.id)!;
    lines.push({...line,name:price.name,unitPriceCents:price.direct,subtotalCents:price.direct*line.quantity});
   }
  }
  const rentals=lines.filter(line=>line.kind!=="addon");
  const {rentalSubtotalCents,addonSubtotalCents}=mixedCartSubtotals(lines);
  let discountCents=0,promoError:string|undefined;
  const code=typeof body.promoCode==="string"?body.promoCode.trim().slice(0,80):"";
  if(code){
   if([...packages.values()].some(pkg=>!pkg.allowPromotions))promoError="Promo codes do not apply to one or more selected packages.";
   else {
    const promo=await validateRentalPromo(db,{businessId,code,items:rentals.map(line=>({...line,rentalUnitPriceCents:line.unitPriceCents}))});
    if(promo.ok)discountCents=promo.discountCents;
    else promoError=promo.error;
   }
  }
  const eligibleAddons=addons.map((addon:any)=>({id:addon.id,name:addon.name,description:addon.public_description??null,imageUrl:addon.image_url??null,unitPriceCents:Number(addon.default_unit_price_cents),maxQuantity:Math.max(1,Number(addon.max_customer_quantity??1)),isPowerGenerator:addon.is_power_generator===true}));
  return send({electrical,lines,rentalSubtotalCents,addonSubtotalCents,discountCents,totalCents:rentalSubtotalCents+addonSubtotalCents-discountCents,available:issues.length===0,issues,promoError,eligibleAddons,equipment} satisfies MixedRentalCartPreview);
 }catch(error){
  if(error instanceof Error&&/^(Choose |The cart exceeds|This rental is limited)/.test(error.message))return send({error:error.message},400);
  console.error("Mixed rental cart preview failed",{businessSlug,error});
  return send({error:"Cart prices or availability could not be verified. Check your rentals or try again."},503);
 }
}
