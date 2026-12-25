"use server";
import { revalidatePath,revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceCapability } from "@/lib/workspace";
import { canManageBusiness, canManageCustomers } from "@/lib/access";
import { zonedDateTimeToUtc } from "@/lib/bookingTime";
import {validateDeliverySettings,type DeliveryPricingSettings,type DeliveryTier} from "@/lib/deliveryPricing";
import {validStripeTaxCode} from "@/lib/stripeTaxCodes";
const text=(f:FormData,k:string)=>String(f.get(k)??"").trim();
const checked=(f:FormData,k:string)=>f.get(k)==="on";
const number=(f:FormData,k:string,fallback=0)=>{const n=Number(text(f,k));return Number.isFinite(n)?n:fallback;};
const refresh=(slug:string)=>{revalidatePath(`/app/${slug}/booking`);revalidatePath(`/book/${slug}`);};
export async function saveBookingSettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking"); if(!canManageBusiness(role)) redirect(`/app/${slug}/booking?error=Only+owners+and+admins+can+change+booking+settings`);
 if(formData.has("additionalDayPricingType")){
  if(business.industry_profile!=="party_rental")redirect(`/app/${slug}/booking?error=Permission+denied`);
  const standardHours=number(formData,"standardRentalHours",24),discountPercent=number(formData,"additionalDayDiscountPercent",0),flatRateRaw=text(formData,"additionalDayFlatRate"),maxDaysRaw=text(formData,"maxRentalDays"),pricingType=text(formData,"additionalDayPricingType")||"full_price";
  if(!Number.isInteger(standardHours)||standardHours<1||standardHours>168||!["full_price","percentage_discount","flat_rate"].includes(pricingType)||discountPercent<0||discountPercent>100||(flatRateRaw&&Number(flatRateRaw)<0)||(maxDaysRaw&&(!Number.isInteger(Number(maxDaysRaw))||Number(maxDaysRaw)<1||Number(maxDaysRaw)>365)))redirect(`/app/${slug}/booking?error=Review+the+multi-day+rental+settings`);
  const {error}=await supabase.from("booking_settings").update({standard_rental_hours:standardHours,allow_multi_day_rentals:checked(formData,"allowMultiDayRentals"),additional_day_pricing_type:pricingType,additional_day_discount_percent:discountPercent,additional_day_flat_rate_cents:flatRateRaw?Math.round(Number(flatRateRaw)*100):null,max_rental_days:maxDaysRaw?Number(maxDaysRaw):null,allow_extended_rental:checked(formData,"allowExtendedRental"),additional_hour_price_cents:Math.round(Math.max(0,number(formData,"additionalHourPrice"))*100),overnight_available:checked(formData,"overnightAvailable"),overnight_price_cents:Math.round(Math.max(0,number(formData,"overnightPrice"))*100),allow_same_day_multiple_bookings:checked(formData,"allowSameDayMultipleBookings"),updated_at:new Date().toISOString(),updated_by:user.id}).eq("business_id",business.id);
  if(error){console.error("Rental pricing settings save failed",{businessId:business.id,code:error.code});redirect(`/app/${slug}/booking?error=Rental+pricing+could+not+be+saved.+Apply+the+latest+database+migration`);}
  refresh(slug);redirect(`/app/${slug}/booking?success=Rental+pricing+updated`);
 }
 const publicSlug=text(formData,"publicSlug").toLowerCase(); if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publicSlug)) redirect(`/app/${slug}/booking?error=Use+letters,+numbers,+and+hyphens+for+the+public+slug`);
 const brand=text(formData,"brandColor"); if(!/^#[0-9a-fA-F]{6}$/.test(brand)) redirect(`/app/${slug}/booking?error=Brand+color+must+be+a+6-digit+hex+color`);
 const questions=text(formData,"intakeQuestions").split("\n").map(q=>q.trim()).filter(Boolean).slice(0,10);const limitRaw=text(formData,"dailyAppointmentLimit");
 const managerPhone=text(formData,"bookingManagerPhone");
 if(managerPhone&&managerPhone.replace(/\D/g,"").length<10)redirect(`/app/${slug}/booking?error=Enter+a+valid+booking+manager+phone+number`);
 const rentalDuration=number(formData,"rentalDurationMinutes",240);if(business.industry_profile==="party_rental"&&(!Number.isInteger(rentalDuration)||rentalDuration<30||rentalDuration>720||rentalDuration%30!==0))redirect(`/app/${slug}/booking?error=Rental+length+must+use+30-minute+increments`);
 const {error}=await supabase.from("booking_settings").upsert({business_id:business.id,enabled:checked(formData,"enabled"),public_slug:publicSlug,logo_url:text(formData,"logoUrl")||null,brand_color:brand,welcome_message:text(formData,"welcomeMessage"),confirmation_message:text(formData,"confirmationMessage"),timezone:text(formData,"timezone")||"America/Phoenix",minimum_notice_hours:number(formData,"minimumNoticeHours",2),maximum_days_ahead:number(formData,"maximumDaysAhead",60),buffer_minutes:number(formData,"bufferMinutes",business.industry_profile==="party_rental"?60:0),daily_appointment_limit:limitRaw?number(formData,"dailyAppointmentLimit"):null,rental_duration_minutes:business.industry_profile==="party_rental"?rentalDuration:240,intake_questions:questions,auto_confirm:checked(formData,"autoConfirm"),collect_address:checked(formData,"collectAddress"),booking_manager_phone:managerPhone||null,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"business_id"});
 if(error){console.error(error);redirect(`/app/${slug}/booking?error=${encodeURIComponent(error.code==="23505"?"That public booking slug is already in use.":"We couldn’t save booking settings.")}`)} refresh(slug);redirect(`/app/${slug}/booking?success=Booking+settings+saved`);
}
export async function saveRentalDeposit(slug:string,formData:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");
 if(!canManageBusiness(role)||business.industry_profile!=="party_rental")redirect(`/app/${slug}/booking?error=Permission+denied`);
 const raw=text(formData,"rentalDepositPercent"),percent=Number(raw);
 if(!raw||!Number.isFinite(percent)||percent<0||percent>100)redirect(`/app/${slug}/booking?error=Rental+deposit+must+be+between+0+and+100+percent`);
 const {error}=await supabase.from("booking_settings").update({rental_deposit_percent:percent,updated_at:new Date().toISOString()}).eq("business_id",business.id);
 if(error){console.error("Rental deposit setting save failed",{businessId:business.id,code:error.code});redirect(`/app/${slug}/booking?error=Rental+deposit+could+not+be+saved.+Apply+the+latest+database+migration`);}
 refresh(slug);redirect(`/app/${slug}/booking?success=Rental+deposit+updated`);
}
export async function saveDeliveryFeeSettings(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");
 if(!canManageBusiness(role))redirect(`/app/${slug}/booking/delivery?error=Only+owners+and+admins+can+change+delivery+settings`);
 let tiers:DeliveryTier[]=[];try{const parsed=JSON.parse(text(formData,"tiers"));if(Array.isArray(parsed))tiers=parsed.map(row=>({upToMiles:Number(row.upToMiles),feeCents:Math.round(Number(row.feeCents))}));}catch{redirect(`/app/${slug}/booking/delivery?error=Delivery+tiers+could+not+be+read`);}
 let timeTiers:NonNullable<DeliveryPricingSettings["timeTiers"]>=[];try{const parsed=JSON.parse(text(formData,"timeTiers"));if(!Array.isArray(parsed))throw new Error();timeTiers=parsed.map(row=>({upToMinutes:Number(row.upToMinutes),feeCents:Math.round(Number(row.feeCents))}));}catch{redirect(`/app/${slug}/booking/delivery?error=Drive-time+tiers+could+not+be+read`);}
 const pricingMethod=text(formData,"pricingMethod")==="time_tiers"?"time_tiers":text(formData,"pricingMethod")==="per_mile"?"per_mile":"distance_tiers",freeRadiusMiles=number(formData,"freeRadiusMiles"),maximumRaw=text(formData,"maximumDistanceMiles"),outsideRaw=text(formData,"outsideAreaAction"),outsideAreaAction=outsideRaw==="block"||outsideRaw==="long_distance_fee"?outsideRaw:"request_quote";
 const pricing:DeliveryPricingSettings={enabled:checked(formData,"enabled"),pricingMethod,freeRadiusMiles,tiers,timeTiers,maximumDriveMinutes:text(formData,"maximumDriveMinutes")?Number(text(formData,"maximumDriveMinutes")):null,perMileRateCents:Math.round(number(formData,"perMileRate")*100),minimumFeeCents:Math.round(number(formData,"minimumFee")*100),maximumDistanceMiles:maximumRaw?Number(maximumRaw):null,outsideAreaAction,longDistanceFeeCents:Math.round(number(formData,"longDistanceFee")*100)};
 const validation=validateDeliverySettings(pricing);if(validation)redirect(`/app/${slug}/booking/delivery?error=${encodeURIComponent(validation)}`);
 const originAddressLine1=text(formData,"originAddressLine1"),originAddressLine2=text(formData,"originAddressLine2")||null,originCity=text(formData,"originCity"),originState=text(formData,"originState").toUpperCase(),originPostalCode=text(formData,"originPostalCode");
 if(pricing.enabled&&(!originAddressLine1||!originCity||!/^[A-Z]{2}$/.test(originState)||!/^\d{5}(?:-\d{4})?$/.test(originPostalCode)))redirect(`/app/${slug}/booking/delivery?error=${encodeURIComponent("Enter a complete starting address.")}`);
 const {data:existing}=await supabase.from("delivery_fee_settings").select("origin_address_line1,origin_address_line2,origin_city,origin_state,origin_postal_code").eq("business_id",business.id).maybeSingle();
 const addressChanged=!existing||existing.origin_address_line1!==originAddressLine1||existing.origin_address_line2!==originAddressLine2||existing.origin_city!==originCity||existing.origin_state!==originState||existing.origin_postal_code!==originPostalCode;
 const {error}=await supabase.from("delivery_fee_settings").upsert({business_id:business.id,enabled:pricing.enabled,origin_address_line1:originAddressLine1||null,origin_address_line2:originAddressLine2,origin_city:originCity||null,origin_state:originState||null,origin_postal_code:originPostalCode||null,origin_country_code:"US",...(addressChanged?{origin_place_id:null,origin_latitude:null,origin_longitude:null}:{}),pricing_method:pricing.pricingMethod,free_radius_miles:pricing.freeRadiusMiles,tiers:pricing.tiers,time_tiers:pricing.timeTiers,maximum_drive_minutes:pricing.maximumDriveMinutes,per_mile_rate_cents:pricing.perMileRateCents,minimum_fee_cents:pricing.minimumFeeCents,maximum_distance_miles:pricing.maximumDistanceMiles,outside_area_action:pricing.outsideAreaAction,long_distance_fee_cents:pricing.longDistanceFeeCents,delivery_taxable:checked(formData,"deliveryTaxable"),updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"business_id"});
 if(error){console.error("Delivery settings save failed",{businessId:business.id,code:error.code});redirect(`/app/${slug}/booking/delivery?error=Delivery+settings+could+not+be+saved.+Apply+the+latest+database+migration`);}
 refresh(slug);revalidatePath(`/app/${slug}/booking/delivery`);redirect(`/app/${slug}/booking/delivery?success=Delivery+policy+updated`);
}
export async function uploadBookingLogo(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageBusiness(role))redirect(`/app/${slug}/booking?error=Only+owners+and+admins+can+change+the+booking+logo`);
 const file=formData.get("logo");
 if(!(file instanceof File)||!file.size)redirect(`/app/${slug}/booking?error=Choose+a+logo+file`);
 const allowed=["image/jpeg","image/png","image/webp"];
 if(file.size>5*1024*1024||!allowed.includes(file.type))redirect(`/app/${slug}/booking?error=Use+a+JPG,+PNG,+or+WebP+logo+under+5MB`);
 const {data:settings}=await supabase.from("booking_settings").select("logo_path,public_slug").eq("business_id",business.id).maybeSingle();
 const extension=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
 const path=`${business.id}/booking-logo-${crypto.randomUUID()}.${extension}`;
 const {error:uploadError}=await supabase.storage.from("booking-branding").upload(path,file,{contentType:file.type,upsert:false});
 if(uploadError){console.error("Booking logo upload failed",{code:uploadError.name,businessId:business.id});redirect(`/app/${slug}/booking?error=The+logo+could+not+be+uploaded`);}
 const {error}=await supabase.from("booking_settings").upsert({business_id:business.id,public_slug:settings?.public_slug??business.slug,logo_path:path,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"business_id"});
 if(error){await supabase.storage.from("booking-branding").remove([path]);console.error("Booking logo save failed",{code:error.code,businessId:business.id});redirect(`/app/${slug}/booking?error=The+logo+could+not+be+saved`);}
 if(settings?.logo_path&&settings.logo_path!==path){const {error:removeError}=await supabase.storage.from("booking-branding").remove([settings.logo_path]);if(removeError)console.warn("Previous booking logo cleanup failed",{code:removeError.name,businessId:business.id});}
 refresh(slug);if(settings?.public_slug)revalidatePath(`/book/${settings.public_slug}`);redirect(`/app/${slug}/booking?success=Booking+logo+updated`);
}
export async function removeBookingLogo(slug:string){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageBusiness(role))redirect(`/app/${slug}/booking?error=Only+owners+and+admins+can+change+the+booking+logo`);
 const {data:settings}=await supabase.from("booking_settings").select("logo_path,public_slug").eq("business_id",business.id).maybeSingle();
 const {error}=await supabase.from("booking_settings").update({logo_path:null,updated_at:new Date().toISOString(),updated_by:user.id}).eq("business_id",business.id);
 if(error){console.error("Booking logo removal failed",{code:error.code,businessId:business.id});redirect(`/app/${slug}/booking?error=The+logo+could+not+be+removed`);}
 if(settings?.logo_path){const {error:removeError}=await supabase.storage.from("booking-branding").remove([settings.logo_path]);if(removeError)console.warn("Booking logo object cleanup failed",{code:removeError.name,businessId:business.id});}
 refresh(slug);if(settings?.public_slug)revalidatePath(`/book/${settings.public_slug}`);redirect(`/app/${slug}/booking?success=Booking+logo+removed`);
}
export async function createService(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))redirect(`/app/${slug}/booking?error=Permission+denied`);
 const name=text(formData,"name");if(!name)redirect(`/app/${slug}/booking?error=Service+name+is+required`);
 const priceRaw=text(formData,"price");const {error}=await supabase.from("services").insert({business_id:business.id,name,description:text(formData,"description")||null,duration_minutes:number(formData,"duration",60),price_amount:priceRaw?number(formData,"price"):null,price_label:text(formData,"priceLabel")||"fixed",active:true,created_by:user.id,updated_by:user.id});
 if(error){console.error(error);redirect(`/app/${slug}/booking?error=We+couldn’t+add+the+service`)}refresh(slug);redirect(`/app/${slug}/booking?success=Service+added`);
}
export async function toggleService(slug:string,formData:FormData){const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))return;await supabase.from("services").update({active:text(formData,"active")!=="true",updated_at:new Date().toISOString(),updated_by:user.id}).eq("id",text(formData,"serviceId")).eq("business_id",business.id);refresh(slug);}
export async function archiveService(slug:string,formData:FormData){const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))return;await supabase.from("services").update({is_deleted:true,active:false,updated_at:new Date().toISOString(),updated_by:user.id}).eq("id",text(formData,"serviceId")).eq("business_id",business.id);refresh(slug);}
export async function replaceAvailability(slug:string,formData:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))redirect(`/app/${slug}/booking?error=Permission+denied`);
 const rows=[] as {business_id:string;weekday:number;start_time:string;end_time:string;active:boolean}[];
 for(let d=0;d<7;d++){if(checked(formData,`day_${d}`)){const start=text(formData,`start_${d}`),end=text(formData,`end_${d}`);if(start&&end&&end>start)rows.push({business_id:business.id,weekday:d,start_time:start,end_time:end,active:true});}}
 await supabase.from("booking_availability").delete().eq("business_id",business.id);if(rows.length){const {error}=await supabase.from("booking_availability").insert(rows);if(error){console.error(error);redirect(`/app/${slug}/booking?error=We+couldn’t+save+availability`)}}refresh(slug);redirect(`/app/${slug}/booking?success=Availability+saved`);
}
export async function addBlackout(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))return;
 const starts=localDateTime(text(formData,"startsAt"),business.timezone),ends=localDateTime(text(formData,"endsAt"),business.timezone);
 if(!starts||!ends||ends<=starts)redirect(`/app/${slug}/booking?error=Enter+a+valid+blocked+time+range`);
 await supabase.from("booking_blackouts").insert({business_id:business.id,starts_at:starts.toISOString(),ends_at:ends.toISOString(),reason:text(formData,"reason")||null,created_by:user.id});
 refresh(slug);redirect(`/app/${slug}/booking?success=Blocked+time+added`);
}
export async function deleteBlackout(slug:string,formData:FormData){const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))return;await supabase.from("booking_blackouts").delete().eq("id",text(formData,"blackoutId")).eq("business_id",business.id);refresh(slug);}

const localDateTime=(value:string,timeZone:string)=>{
 const [date,time]=value.split("T");if(!date||!time)return null;
 const parsed=zonedDateTimeToUtc(date,time.slice(0,5),timeZone);
 return Number.isNaN(parsed.getTime())?null:parsed;
};
export async function addTechnicianTimeOff(slug:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))redirect(`/app/${slug}/booking?error=Permission+denied`);
 const technicianId=text(formData,"technicianId"),starts=localDateTime(text(formData,"startsAt"),business.timezone),ends=localDateTime(text(formData,"endsAt"),business.timezone);
 if(!technicianId||!starts||!ends||ends<=starts)redirect(`/app/${slug}/booking?error=Enter+a+valid+technician+and+time-off+range`);
 const {data:technician}=await supabase.from("technician_profiles").select("id").eq("id",technicianId).eq("business_id",business.id).eq("is_active",true).maybeSingle();
 if(!technician)redirect(`/app/${slug}/booking?error=Technician+not+found`);
 const {error}=await supabase.from("technician_time_off").insert({business_id:business.id,technician_id:technicianId,starts_at:starts.toISOString(),ends_at:ends.toISOString(),reason:text(formData,"reason")||null,created_by:user.id});
 if(error){console.error("Technician time off insert failed",{code:error.code,businessId:business.id,technicianId});redirect(`/app/${slug}/booking?error=Time+off+could+not+be+saved`);}
 revalidatePath(`/app/${slug}/booking`);redirect(`/app/${slug}/booking?success=Technician+time+off+saved`);
}
export async function deleteTechnicianTimeOff(slug:string,formData:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");if(!canManageCustomers(role))redirect(`/app/${slug}/booking?error=Permission+denied`);
 const {error}=await supabase.from("technician_time_off").delete().eq("id",text(formData,"timeOffId")).eq("business_id",business.id);
 if(error){console.error("Technician time off removal failed",{code:error.code,businessId:business.id});redirect(`/app/${slug}/booking?error=Time+off+could+not+be+removed`);}
 revalidatePath(`/app/${slug}/booking`);redirect(`/app/${slug}/booking?success=Technician+time+off+removed`);
}
export async function saveRentalDeliveryRule(slug:string,formData:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");
 const fail=(message:string):never=>redirect(`/app/${slug}/booking/delivery?error=${encodeURIComponent(message)}`);
 if(!canManageBusiness(role))fail("Permission denied");
 const id=text(formData,"ruleId"),minimumRaw=text(formData,"minimumRentalSubtotal");
 const validMoney=(value:string)=>value!==""&&Number.isFinite(Number(value))&&Number(value)>=0&&Number.isSafeInteger(Math.round(Number(value)*100));
 if(!validMoney(minimumRaw))fail("Enter a valid minimum rental subtotal.");
 const mode=text(formData,"deliveryFeeMode"),base=text(formData,"deliveryFeeOverride");
 if(!["inherit","free","custom"].includes(mode)||(mode==="custom"&&!validMoney(base)))fail("Enter a valid base delivery fee.");
 let existingZones:Record<string,number|null>={};
 if(id){
  const {data,error}=await supabase.from("rental_delivery_rules").select("id,zone_overrides").eq("business_id",business.id).eq("id",id).maybeSingle();
  if(error||!data)fail("Rental delivery rule not found.");
  existingZones=data!.zone_overrides??{};
 }
 const active=checked(formData,"active");
 if(active){
  const {data,error}=await supabase.from("rental_delivery_rules").select("id").eq("business_id",business.id).eq("active",true);
  if(error)fail("Could not verify active rental delivery rules.");
  if((data??[]).some(row=>row.id!==id))fail("Another rental delivery rule is active. Deactivate it before activating this rule.");
 }
 const zones={...existingZones};
 for(const key of formData.keys())if(key.startsWith("zoneOverride_")){
  const zone=key.slice(13),zoneMode=text(formData,key),fee=text(formData,`zoneFee_${zone}`);
  if(!["inherit","free","custom"].includes(zoneMode)||(zoneMode==="custom"&&!validMoney(fee)))fail("Enter a valid zone delivery fee.");
  zones[zone]=zoneMode==="inherit"?null:zoneMode==="free"?0:Math.round(Number(fee)*100);
 }
 const payload={business_id:business.id,name:text(formData,"name")||"Rental delivery rule",active,
  categories:formData.getAll("category").map(String).filter(Boolean),minimum_rental_subtotal_cents:Math.round(Number(minimumRaw)*100),
  delivery_fee_override_cents:mode==="inherit"?null:mode==="free"?0:Math.round(Number(base)*100),
  zone_overrides:zones,updated_at:new Date().toISOString()};
 const result=id
  ?await supabase.from("rental_delivery_rules").update(payload).eq("business_id",business.id).eq("id",id).select("id").maybeSingle()
  :await supabase.from("rental_delivery_rules").insert(payload).select("id").single();
 if(result.error||!result.data)fail("Rental delivery rule could not be saved.");
 revalidateTag("public-promotion-inventory");
 revalidatePath(`/app/${slug}/booking/delivery`);refresh(slug);
 redirect(`/app/${slug}/booking/delivery?success=Rental+delivery+rule+saved`);
}
export async function manageRentalDeliveryRule(slug:string,formData:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");
 const path=`/app/${slug}/booking/delivery`;
 if(!canManageBusiness(role))redirect(`${path}?error=Permission+denied`);
 const id=text(formData,"ruleId"),operation=text(formData,"operation");
 if(!id||!["deactivate","delete"].includes(operation)||(operation==="delete"&&!checked(formData,"confirmDelete")))redirect(`${path}?error=Invalid+rule+operation`);
 const query=operation==="delete"?supabase.from("rental_delivery_rules").delete():supabase.from("rental_delivery_rules").update({active:false,updated_at:new Date().toISOString()});
 const {data,error}=await query.eq("business_id",business.id).eq("id",id).select("id").maybeSingle();
 if(error||!data)redirect(`${path}?error=Rental+delivery+rule+could+not+be+updated`);
 revalidateTag("public-promotion-inventory");
 revalidatePath(path);refresh(slug);
 redirect(`${path}?success=Rental+delivery+rule+updated`);
}
export type RentalSetupSaveState={status:"idle"|"success"|"error";message?:string;savedAt?:number};
export async function saveRentalSetupService(slug:string,_previous:RentalSetupSaveState,formData:FormData):Promise<RentalSetupSaveState>{
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"online_booking");
 if(!canManageBusiness(role))return{status:"error",message:"Only owners and admins can change setup pricing."};
 const prices:Record<string,number>={};
 for(const [key,raw] of formData.entries())if(key.startsWith("setupPrice_")){
  const category=key.slice(11);if(text(formData,`setupCategoryMode_${category}`)!=="eligible")continue;
  const value=Number(raw);if(!Number.isFinite(value)||value<0)return{status:"error",message:`Enter a valid per-unit price for ${category}.`};prices[category]=Math.round(value*100);
 }
 const submittedProductIds:string[]=[];
 const submittedProductOverrides:Record<string,number|null>={};
 for(const [key,raw] of formData.entries())if(key.startsWith("setupProductMode_")){
  const id=key.slice(17),mode=String(raw); submittedProductIds.push(id);
  if(mode==="inherit")continue;
  if(mode==="ineligible"){submittedProductOverrides[id]=null;continue;}
  const value=Number(text(formData,`setupProductPrice_${id}`));
  if(!Number.isFinite(value)||value<0)return{status:"error",message:"Enter a valid custom setup price."};
  submittedProductOverrides[id]=mode==="complimentary"?0:Math.round(value*100);
 }
 const minimumRaw=text(formData,"setupMinimum"),minimum=Number(minimumRaw);
 if(!Number.isFinite(minimum)||minimum<0)return{status:"error",message:"Enter a valid minimum setup charge."};
 const taxableRaw=text(formData,"setupTaxable"),serviceTaxable=taxableRaw==="inherit"?null:taxableRaw==="true"?true:taxableRaw==="false"?false:undefined,serviceTaxCode=text(formData,"setupTaxCode")||null;
 if(serviceTaxable===undefined||!validStripeTaxCode(serviceTaxCode))return{status:"error",message:"Choose a valid setup tax treatment and Stripe Tax code."};
 const setupEnabled=checked(formData,"setupEnabled");
 if(setupEnabled&&serviceTaxable!==false){const {data:billing}=await supabase.from("business_billing_settings").select("tax_enabled,tax_calculation_method,default_invoice_item_taxable,default_service_stripe_tax_code").eq("business_id",business.id).maybeSingle();if(billing?.tax_enabled&&billing.tax_calculation_method==="automatic"&&(serviceTaxable??billing.default_invoice_item_taxable??true)&&!serviceTaxCode&&!billing.default_service_stripe_tax_code)return{status:"error",message:"Set a setup and teardown Stripe Tax classification before enabling this taxable service."};}
 const allowPackageSetup=checked(formData,"allowPackageSetup");
 const {data:saved,error}=await supabase.rpc("save_rental_setup_service_settings",{p_business_id:business.id,p_enabled:setupEnabled,p_service_name:text(formData,"setupName")||"Setup and teardown",p_service_description:text(formData,"setupDescription")||null,p_minimum_charge_cents:Math.round(minimum*100),p_prices_by_category:prices,p_submitted_product_ids:submittedProductIds,p_submitted_product_overrides:submittedProductOverrides,p_taxable:serviceTaxable,p_tax_code:serviceTaxCode,p_allow_package_setup:allowPackageSetup});
 if(error){console.error("Setup service save failed",{businessId:business.id,code:error.code});return{status:"error",message:"Setup pricing could not be saved. Please try again."};}
 const expectedOverrides=saved?.product_overrides as Record<string,number|null>|undefined;
 if(!saved||saved.business_id!==business.id||saved.allow_package_setup!==allowPackageSetup||Number(saved.minimum_charge_cents)!==Math.round(minimum*100)||JSON.stringify(saved.prices_by_category??{})!==JSON.stringify(prices)||!expectedOverrides){console.error("Setup service settings verification failed",{businessId:business.id});return{status:"error",message:"Setup pricing could not be verified. Please try again."};}
 refresh(slug);revalidatePath(`/app/${slug}/booking/delivery`);return{status:"success",message:"Setup and teardown pricing saved.",savedAt:Date.now()};
}
