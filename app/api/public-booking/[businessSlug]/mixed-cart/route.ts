import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicRentalPackages,publicPackageSavings} from "@/lib/publicRentalPackages";
import {packagePreviewSchedule} from "@/lib/packageAvailability";
import {previewMobileRentalAvailability} from "@/lib/mobileRentalPreview";
import {mixedCartEquipment,mixedCartSubtotals,mixedResourceShortfalls,parseRentalSelections,type CartPreviewLine,type MixedRentalCartPreview} from "@/lib/mixedRentalCart";
import {resolveRentalDatePrice,resolveRentalItemPrice} from "@/lib/rentalDatePricing";
import {eligibleCustomerAddons} from "@/lib/customerAddonEligibility";
import {validateRentalPromo} from "@/lib/discounts";
import {qualifiesForChristmasRentalOffer,qualifiesForThanksgivingRentalOffer,thanksgivingOfferPricingRules,thanksgivingPricingDate,christmasPricingDate} from "@/lib/thanksgivingRentalOffer";
import {applyRentalDatePrice} from "@/lib/rentalPricing";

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
 const packageIds=selections.filter(line=>line.kind==="package").map(line=>line.id);
 if(!packageIds.length)return send({error:"Choose a package to preview a mixed cart."},400);
 try{
  const db=getSupabaseAdmin();
  if(!db)return send({error:"Cart preview is temporarily unavailable."},503);
  const settings=await loadPublicBookingSettings(businessSlug);
  if(!settings)return send({error:"Booking page not found."},404);
  const businessId=settings.business_id;
  const packages=new Map((await loadPublicRentalPackages(db,businessId,packageIds)).map(pkg=>[pkg.card.id,pkg]));
  if(packages.size!==packageIds.length)return send({error:"A package in your cart is no longer available. Remove it to continue."},409);
  const equipment=mixedCartEquipment(selections,new Map([...packages].map(([id,pkg])=>[id,pkg.items])));
  const preview=await previewMobileRentalAvailability(db,businessId,{items:equipment,schedule},true);
  const issues=[...new Set(preview.conflicts.map(conflict=>conflict.message))];
  issues.push(...mixedResourceShortfalls(preview.packageResources??[]));
  if(!preview.packageResources?.length&&issues.length===0)issues.push("Equipment availability could not be verified.");
  const {eventDate:rentalDate,pickupDate:rentalEndDate}=schedule;
  const directIds=new Set(selections.filter(line=>line.kind==="rental").map(line=>line.id));
  const prices=new Map(await Promise.all(equipment.map(async ({inventoryItemId})=>{
   // The normal date-price resolver validates each component's rental duration.
   const normal=()=>resolveRentalItemPrice(db,{businessId,rentalItemId:inventoryItemId,rentalDate,rentalEndDate});
   const usedInPackage=[...packages.values()].some(pkg=>pkg.items.some(item=>item.inventoryItemId===inventoryItemId));
   let holidayPrice:number|undefined,holidayName:string|undefined;
   if(directIds.has(inventoryItemId)&&["thanksgiving","christmas"].includes(body.offer)){
    const {data:item,error}=await db.from("inventory_items").select("name,category").eq("business_id",businessId).eq("id",inventoryItemId).eq("active",true).maybeSingle();
    if(error)throw error;
    const offer={offer:body.offer,businessId,rentalDate,rentalEndDate,item:item??{}};
    const christmas=qualifiesForChristmasRentalOffer(offer);
    if(item&&(christmas||qualifiesForThanksgivingRentalOffer(offer))){
     const pricingRulesOverride={standardRentalHours:24,allowMultiDay:true,additionalDayPricingType:"percentage_discount" as const,additionalDayDiscountPercent:100,additionalDayFlatRateCents:null,maxRentalDays:null};
     const price=await resolveRentalItemPrice(db,{businessId,rentalItemId:inventoryItemId,rentalDate,rentalEndDate,pricingRulesOverride});
     const base=await resolveRentalDatePrice(db,{businessId,rentalItemId:inventoryItemId,rentalDate:christmas?christmasPricingDate():thanksgivingPricingDate(rentalDate),timeZone:"America/Phoenix"});
     holidayPrice=applyRentalDatePrice(base,price.rentalDays,thanksgivingOfferPricingRules(price.rules)).totalUnitPriceCents+price.durationAdjustmentCents;
     holidayName=item.name;
    }
   }
   const price=holidayPrice===undefined||usedInPackage?await normal():null;
   return [inventoryItemId,{name:String(price?.item.name??holidayName),individual:price?.finalRentalPriceCents??0,direct:holidayPrice??price!.finalRentalPriceCents}] as const;
  })));
  const addons=await eligibleCustomerAddons(db,{businessId,rentalItemIds:equipment.map(item=>item.inventoryItemId),date:rentalDate,startTime:schedule.eventStartTime,endTime:schedule.pickupTime});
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
    const unitPriceCents=pkg.priceForDate(rentalDate);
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
  const eligibleAddons=addons.map((addon:any)=>({id:addon.id,name:addon.name,description:addon.description??null,imageUrl:addon.image_url??null,unitPriceCents:Number(addon.default_unit_price_cents),maxQuantity:Math.max(1,Number(addon.max_customer_quantity??1)),isPowerGenerator:addon.is_power_generator===true}));
  return send({lines,rentalSubtotalCents,addonSubtotalCents,discountCents,totalCents:rentalSubtotalCents+addonSubtotalCents-discountCents,available:issues.length===0,issues,promoError,eligibleAddons} satisfies MixedRentalCartPreview);
 }catch(error){
  if(error instanceof Error&&/^(Choose |The cart exceeds|This rental is limited)/.test(error.message))return send({error:error.message},400);
  console.error("Mixed rental cart preview failed",{businessSlug,error});
  return send({error:"Cart prices or availability could not be verified. Check your rentals or try again."},503);
 }
}
