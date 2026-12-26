import {cache} from "react";
import {rentalDeliveryRuleFromRows,type RentalDeliveryRule} from "@/lib/rentalDeliveryRules";
import {loadPromotionEligibility,filterPromotionInventory} from "@/lib/promotionEligibility";
import {loadPublicRentalPackages,type PublicRentalPackage} from "@/lib/publicRentalPackages";
import {unstable_cache} from "next/cache";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {stripePaymentsReady} from "@/lib/stripeConnect";
import {addDays, dateInTimeZone, zonedDateTimeToUtc} from "@/lib/bookingTime";

const publicBookingCacheMiss=Symbol("public-booking-cache-miss");
const publicBookingRetryDelayMs=350;
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const isFutureIssuedJwtError=(error:{code?:string|null;message?:string|null}|null)=>error?.code==="PGRST303"&&/jwt issued at future/i.test(error.message??"");

async function queryPublicBookingSettings(businessSlug:string){
  const supabase=getSupabaseAdmin();
  if(!supabase)return null;
  for(let attempt=1;attempt<=2;attempt++){
    const { data: settings, error } = await supabase
      .from("booking_settings")
      .select("business_id,enabled,logo_path,logo_url,brand_color,welcome_message,collect_address,intake_questions,maximum_days_ahead,timezone,buffer_minutes,rental_duration_minutes,standard_rental_hours,allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents,max_rental_days,rental_deposit_percent,businesses(name,phone,website_url,industry_profile)")
      .ilike("public_slug", businessSlug)
      .eq("enabled", true)
      .maybeSingle();
    if(!error){
      if(attempt===2)console.info("Public booking settings lookup recovered after retry",{businessSlug});
      return settings??null;
    }
    const retryable=isFutureIssuedJwtError(error);
    console.error("Public booking settings lookup failed",{businessSlug,attempt,willRetry:retryable&&attempt===1,code:error.code??null,message:error.message??null,details:error.details??null,hint:error.hint??null});
    if(!retryable||attempt===2)return null;
    await sleep(publicBookingRetryDelayMs);
  }
  return null;
}

const loadCachedPublicBookingSettings=unstable_cache(async(businessSlug:string)=>{
  const settings=await queryPublicBookingSettings(businessSlug);
  if(!settings)throw publicBookingCacheMiss;
  return settings;
},["public-booking-settings"],{revalidate:300});

export const loadPublicBookingSettings=cache(async(businessSlug:string)=>{
  try{return await loadCachedPublicBookingSettings(businessSlug);}catch(error){if(error===publicBookingCacheMiss)return null;throw error;}
});

async function queryPublicBookingData(businessSlug:string,promotionCode?:string,promotionId?:string){
  const supabase=getSupabaseAdmin();
  if(!supabase)throw publicBookingCacheMiss;
  const settings=await loadPublicBookingSettings(businessSlug);
  if (!settings) throw publicBookingCacheMiss;
  const businessRelation=settings.businesses as {name?:string;phone?:string|null;website_url?:string|null;industry_profile?:string|null}|{name?:string;phone?:string|null;website_url?:string|null;industry_profile?:string|null}[]|null|undefined;
  const businessRecord=Array.isArray(businessRelation)?businessRelation[0]:businessRelation;
  const businessName = businessRecord?.name;
  const businessPhone=businessRecord?.phone??null;
  const isPartyRental = businessRecord?.industry_profile === "party_rental";
  const timezone=settings.timezone??"America/Phoenix";
  const firstDate=dateInTimeZone(new Date(),timezone),lastDate=addDays(firstDate,395);
  // Start independent tenant-scoped reads together after resolving the tenant.
  const partyReads=isPartyRental?Promise.all([
    (async()=>{if(promotionCode)return [];try{return (await loadPublicRentalPackages(supabase,settings.business_id)).map(entry=>entry.card);}catch(error){console.error("Booking packages could not load",{businessSlug,error});return [];}})(),
    supabase.from("business_payment_accounts").select("onboarding_status,charges_enabled,payouts_enabled").eq("business_id",settings.business_id).eq("provider","stripe").maybeSingle(),
    supabase.from("inventory_items").select("id,name,category,category_id,description,daily_price_cents,image_url,allow_quantity,stock_quantity,power_outlets_required,power_instructions,length_ft,width_ft,height_ft,standard_rental_hours_override,allow_multi_day_override,additional_day_pricing_type_override,additional_day_discount_percent_override,additional_day_flat_rate_cents_override,max_rental_days_override,operator_mode,operator_hourly_rate_cents,operator_default_selected,inventory_item_specifications(label,value,icon,sort_order,is_public),inventory_item_booking_options(id,name,required,sort_order,inventory_item_booking_option_choices(id,label,price_adjustment_cents,sort_order))").eq("business_id",settings.business_id).eq("active",true),
    supabase.from("inventory_items").select("id,stock_quantity").eq("business_id",settings.business_id),
    supabase.from("rental_listing_inventory_requirements").select("listing_inventory_item_id,resource_inventory_item_id,quantity_required").eq("business_id",settings.business_id),
    supabase.from("rental_inventory_categories").select("id,name,sort_order").eq("business_id",settings.business_id).order("sort_order").order("name"),
    supabase.from("rental_item_upsells").select("source_item_id,suggested_item_id,sort_order").eq("business_id",settings.business_id).order("sort_order"),
    supabase.from("blocked_dates").select("inventory_item_id,blocked_date").eq("business_id",settings.business_id),
    supabase.from("rental_item_pricing_rules").select("rental_item_id,fixed_price_cents").eq("business_id",settings.business_id).eq("active",true),
    supabase.from("rental_delivery_rules").select("*").eq("business_id",settings.business_id).eq("active",true),
    supabase.from("booking_blackouts").select("starts_at,ends_at").eq("business_id",settings.business_id)
      .lt("starts_at",zonedDateTimeToUtc(addDays(lastDate,1),"00:00",timezone).toISOString())
      .gt("ends_at",zonedDateTimeToUtc(firstDate,"00:00",timezone).toISOString()),
  ]):null;
  const logoRead=settings.logo_path?supabase.storage.from("booking-branding").createSignedUrl(settings.logo_path,3600):Promise.resolve({data:null});
  const [{ data: hours }, { data: services }, {data:websiteSettings}, {data:signedLogo}] = await Promise.all([
    supabase
      .from("booking_availability")
      .select("weekday,start_time,end_time")
      .eq("business_id", settings.business_id)
      .eq("active", true),
    isPartyRental
      ? Promise.resolve({data:[]})
      : supabase
          .from("services")
          .select("id,name,description,duration_minutes,price_amount,price_label")
          .eq("business_id", settings.business_id)
          .eq("active", true)
          .eq("is_deleted", false)
          .order("sort_order")
          .order("name"),
    supabase.from("business_website_settings").select("full_day_rental_message,meta_pixel_id,meta_pixel_default_measurement_enabled,cancellation_policy_enabled,cancellation_policy_text,require_cancellation_acknowledgment,weather_policy_text,rental_waiver_policy_text").eq("business_id",settings.business_id).maybeSingle(),
    logoRead,
  ]);
  const schedule = Object.fromEntries(
    (hours ?? []).map((hour: any) => [
      hour.weekday,
      { start: hour.start_time.slice(0, 5), end: hour.end_time.slice(0, 5) },
    ]),
  );
  const bookingLogo = signedLogo?.signedUrl ?? settings.logo_url ?? null;
  let rentalInventory: any[] = [];
  const rentalCapacity: Record<string, Record<string, number>> = {};
  const rentalResourceCapacity: Record<string,number> = {};
  let rentalUpsells: Record<string,string[]> = {};
  let rentalOnlinePaymentsReady = false;
  let rentalMinimumRule:RentalDeliveryRule|undefined;
  let rentalPackages:PublicRentalPackage[]=[];
  const rentalBlockedDates: string[] = [];
  const rentalBlockedDatesByItem: Record<string,string[]> = {};
  if (isPartyRental) {
    const [packagesResult,{data:paymentAccount},{data},{data:resourceItems},{data:requirements},{data:rentalCategories},{data:upsells},{data:itemBlockedDates},{data:dateRules,error:dateRulesError},{data:deliveryRules,error:deliveryRulesError},{data:blackouts}]=await partyReads!;
    if(deliveryRulesError)throw new Error("Rental delivery rules could not be loaded.");
    rentalMinimumRule=rentalDeliveryRuleFromRows(deliveryRules);
    rentalPackages=packagesResult;
    rentalOnlinePaymentsReady=stripePaymentsReady(paymentAccount??{});
    const categoryOrder=new Map((rentalCategories??[]).map((row,index)=>[row.id,{rank:index,name:row.name}])),requirementsByListing=new Map<string,{inventoryItemId:string;quantityRequired:number}[]>();
    for(const row of requirements??[])(requirementsByListing.get(row.listing_inventory_item_id)??requirementsByListing.set(row.listing_inventory_item_id,[]).get(row.listing_inventory_item_id)!).push({inventoryItemId:row.resource_inventory_item_id,quantityRequired:Number(row.quantity_required)});
    if(dateRulesError)throw new Error("Rental date pricing could not be loaded.");
    const startingPrices=new Map<string,number>();for(const rule of dateRules??[])startingPrices.set(rule.rental_item_id,Math.min(startingPrices.get(rule.rental_item_id)??Infinity,Number(rule.fixed_price_cents)));
    rentalInventory=(data??[]).map(item=>({...item,has_custom_date_pricing:startingPrices.has(item.id),starting_price_cents:Math.min(item.daily_price_cents,startingPrices.get(item.id)??item.daily_price_cents),required_inventory:requirementsByListing.get(item.id)??[{inventoryItemId:item.id,quantityRequired:1}]})).sort((left,right)=>{const a=categoryOrder.get(left.category_id)??{rank:Number.MAX_SAFE_INTEGER,name:left.category||"Other rentals"},b=categoryOrder.get(right.category_id)??{rank:Number.MAX_SAFE_INTEGER,name:right.category||"Other rentals"};return a.rank-b.rank||a.name.localeCompare(b.name)||left.name.localeCompare(right.name);});
    for(const resource of resourceItems??[])rentalResourceCapacity[resource.id]=Number(resource.stock_quantity);
    if(promotionCode){
      const {data:discount,error:discountError}=await supabase.from("discounts").select("id,is_active,applies_to").eq("business_id",settings.business_id).eq("normalized_code",promotionCode.trim().toUpperCase()).maybeSingle();
      if(discountError)throw new Error("Promotion could not be loaded.");
      if(discount?.is_active){
        const eligibility=await loadPromotionEligibility(supabase,settings.business_id,discount.id);
        rentalInventory=promotionId&&promotionId!==eligibility.promotionId?[]:filterPromotionInventory(rentalInventory,discount.applies_to,eligibility.eligibleIds);
      }
    }
    rentalUpsells=(upsells??[]).reduce((map:Record<string,string[]>,row)=>{(map[row.source_item_id]??=[]).push(row.suggested_item_id);return map;},{});
    for(const row of itemBlockedDates??[]){
      if(!row.inventory_item_id||!row.blocked_date)continue;
      (rentalBlockedDatesByItem[row.inventory_item_id]??=[]).push(String(row.blocked_date));
    }
    const blackoutWindows=(blackouts??[]).map(row=>({start:new Date(row.starts_at).getTime(),end:new Date(row.ends_at).getTime()}));
    // Only inspect dates touched by a blackout, rather than formatting every
    // day in the booking horizon when a tenant has a short closure.
    const blackoutDates=new Set<string>();
    for(const window of blackoutWindows){
      const start=dateInTimeZone(new Date(window.start),timezone),end=dateInTimeZone(new Date(window.end),timezone);
      for(let value=start<firstDate?firstDate:start;value<=lastDate&&value<=end;value=addDays(value,1))blackoutDates.add(value);
    }
    for(const value of [...blackoutDates].sort()){
      const dayStart=zonedDateTimeToUtc(value,"00:00",timezone).getTime(),dayEnd=zonedDateTimeToUtc(addDays(value,1),"00:00",timezone).getTime();
      if(blackoutWindows.some(window=>window.start<=dayStart&&window.end>=dayEnd))rentalBlockedDates.push(value);
    }
  }
  const metaPixelId=typeof websiteSettings?.meta_pixel_id==="string"&&/^[0-9]{8,24}$/.test(websiteSettings.meta_pixel_id.trim())?websiteSettings.meta_pixel_id.trim():null;
  return {fullDayRentalMessage:websiteSettings?.full_day_rental_message,cancellationPolicy:websiteSettings,settings,services:services??[],schedule,businessName,businessPhone,bookingLogo,metaPixelId,metaPixelDefaultMeasurementEnabled:Boolean(websiteSettings?.meta_pixel_default_measurement_enabled),isPartyRental,rentalMinimumRule,rentalInventory,rentalPackages,rentalCapacity,rentalResourceCapacity,rentalUpsells,rentalOnlinePaymentsReady,rentalBlockedDates,rentalBlockedDatesByItem};
}

const loadCachedPublicBookingData=unstable_cache(queryPublicBookingData,["public-booking-page"],{revalidate:300,tags:["public-promotion-inventory"]});

export async function loadPublicBookingData(businessSlug:string,promotionCode?:string,promotionId?:string){
  try{return await loadCachedPublicBookingData(businessSlug,promotionCode,promotionId);}catch(error){if(error===publicBookingCacheMiss)return null;throw error;}
}
