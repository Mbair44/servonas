import {assertPublicRentalPeriod,rentalOfferPricingContext} from "@/lib/thanksgivingRentalOffer";
import {publicRentalPriceFailureMessage} from "@/lib/publicRentalPriceError";
import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {calculateResolvedRentalItemPrice,rentalPricingDate,resolveRentalDatePrice} from "@/lib/rentalDatePricing";
import type {RentalDatePrice} from "@/lib/rentalPricing";
import {CheckoutTiming} from "@/lib/checkoutTiming";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const timing=new CheckoutTiming("catalog_prices");
 const {businessSlug}=await params,db=getSupabaseAdmin();
 if(!db)return NextResponse.json({error:"Pricing is temporarily unavailable."},{status:503});
 try{
  const body=await request.json(),ids:unknown[]=Array.isArray(body.itemIds)?body.itemIds:[];
  if(!ids.length||ids.length>50||ids.some(id=>typeof id!=="string")||new Set(ids).size!==ids.length)throw new Error("Choose up to 50 different rental items.");
  const {data:settings}=await timing.measure("tenant_settings",()=>db.from("booking_settings").select("*").ilike("public_slug",businessSlug).eq("enabled",true).maybeSingle());
  if(!settings)return NextResponse.json({error:"Booking page not found."},{status:404});
  const validIds=(ids as string[]).filter(id=>uuid.test(id));
  const {data:items,error}=await timing.measure("inventory",()=>db.from("inventory_items").select("*").eq("business_id",settings.business_id).eq("active",true).in("id",validIds));
  if(error)throw new Error("Rental pricing is unavailable. Please retry.");
  const byId=new Map((items??[]).map(item=>[item.id,item]));
  const rentalDate=String(body.rentalDate??""),endDate=String(body.rentalEndDate??body.rentalDate??"");
  const timezone=settings.timezone??"America/Phoenix";
  const failures=new Map<string,unknown>();
  const groups=new Map<string,Array<{id:string;item:any;offer:ReturnType<typeof rentalOfferPricingContext>}>>();
  for(const id of ids as string[]){
   try{
    const item=byId.get(id.toLowerCase());if(!item)throw new Error("Rental pricing is unavailable for this item.");
    assertPublicRentalPeriod({offer:body.offer,businessId:settings.business_id,rentalDate,rentalEndDate:endDate,item});
    const offer=rentalOfferPricingContext({offer:body.offer,businessId:settings.business_id,rentalDate,rentalEndDate:endDate,item});
    const date=rentalPricingDate(offer?.pricingDate??rentalDate,timezone);
    const group=groups.get(date)??[];group.push({id,item,offer});groups.set(date,group);
   }catch(error){failures.set(id,error);}
  }
  const resolved=new Map<string,ReturnType<typeof calculateResolvedRentalItemPrice>>();
  await timing.measure("date_prices",()=>Promise.all([...groups].map(async ([date,group])=>{
   const batch=await db.rpc("resolve_rental_date_prices",{p_business_id:settings.business_id,p_rental_item_ids:group.map(row=>row.id),p_rental_date:date});
   // Deployments may briefly run before the additive migration is applied.
   // The fallback uses the same canonical function and the same tenant scope.
   if(batch.error&&batch.error.code!=="PGRST202"){for(const row of group)failures.set(row.id,new Error("Rental pricing is unavailable."));return;}
   const prices=new Map<string,RentalDatePrice>((Array.isArray(batch.data)?batch.data:[]).map((row:{rentalItemId:string;price:RentalDatePrice})=>[row.rentalItemId,row.price]));
   await Promise.all(group.map(async row=>{
    try{
     const datePrice=batch.error?await resolveRentalDatePrice(db,{businessId:settings.business_id,rentalItemId:row.id,rentalDate:date,timeZone:timezone}):prices.get(row.id.toLowerCase());
     if(!datePrice||!Number.isSafeInteger(datePrice.originalBasePriceCents)||!Number.isSafeInteger(datePrice.dateAdjustedBasePriceCents)||datePrice.dateAdjustedBasePriceCents<0||datePrice.rentalDate!==date)throw new Error("Rental pricing is unavailable.");
     resolved.set(row.id,calculateResolvedRentalItemPrice({item:row.item,settings,datePrice,rentalDate,endDate,offer:row.offer,additionalHours:body.additionalHours??0,overnight:body.overnight===true}));
    }catch(error){failures.set(row.id,error);}
   }));
  })));
  const prices=(ids as string[]).map(id=>{
   const p=resolved.get(id);
   if(!p)return {rentalItemId:id,error:publicRentalPriceFailureMessage(failures.get(id))};
   return {rentalItemId:id,baseUnitPriceCents:p.dateAdjustedBasePriceCents,originalBasePriceCents:p.originalBasePriceCents,dateAdjustedBasePriceCents:p.dateAdjustedBasePriceCents,totalUnitPriceCents:p.totalUnitPriceCents,finalRentalPriceCents:p.finalRentalPriceCents,rentalDays:p.rentalDays,multiDayAdjustmentCents:p.multiDayAdjustmentCents,additionalDayUnitPriceCents:p.additionalDayUnitPriceCents,durationAdjustmentCents:p.durationAdjustmentCents,christmasExtraDays:p.christmasExtraDays,appliedDateRuleType:p.appliedDateRuleType,appliedDateRuleName:p.appliedDateRuleName,rentalDate:p.rentalDate};
  });
  return NextResponse.json({prices},{headers:{"Cache-Control":"no-store",...timing.headers()}});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Pricing could not be resolved. Please retry."},{status:400});}
}
