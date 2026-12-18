"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {suggestPlatformLabel} from "@/lib/platformSubdomain";
import {timeZones} from "@/lib/phase2cSetup";


const val=(f:FormData,k:string)=>String(f.get(k)??"").trim();
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function go(id:string,step:number,error?:string):never{
 const q=new URLSearchParams({business:id,step:String(step)});
 if(error)q.set("error",error);
 redirect("/setup?"+q);
}
async function context(f:FormData,step:number){
 const id=val(f,"business");if(!idPattern.test(id))redirect("/setup");
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser();
 if(!user?.email_confirmed_at)redirect("/login?next=/setup");
 const [{data:member},{data:state},{data:business}]=await Promise.all([
  db.from("business_members").select("role").eq("business_id",id).eq("user_id",user.id).maybeSingle(),
  db.from("customer_onboarding").select("journey").eq("business_id",id).maybeSingle(),
  db.from("businesses").select("id,slug,name").eq("id",id).eq("is_deleted",false).maybeSingle()
 ]);
 if(!member||!["owner","admin"].includes(member.role)||!state||!business)go(id,step,"Workspace access required.");
 return {db,user,id,business,state};
}
function refresh(id:string,slug:string){revalidatePath("/setup");revalidatePath(`/app/${slug}`);revalidatePath(`/sites/${slug}`);revalidatePath("/book/[slug]","page");revalidatePath("/sites/domain/[domain]","page");void id;}
export async function setupNavigate(f:FormData){
 const step=Number(val(f,"step")),{db,id,state}=await context(f,4);
 const target=Number(val(f,"target"));
 if(!Number.isInteger(target)||target<2||target>5||(state.journey==="external"&&target<4))go(id,4,"Invalid step.");
 const skipped=f.getAll("skipped").map(String);
 const {error}=await db.rpc("phase2c_progress",{p_business:id,p_step:target,p_skipped:skipped});
 if(error)go(id,step||4,"Could not save progress.");
 if(val(f,"exit")==="yes")redirect("/app");
 go(id,target);
}
export async function saveSetupBrand(f:FormData){
 const {db,id,business,user}=await context(f,2);
 const {error}=await db.rpc("phase2c_save_branding",{p_business:id,p_name:val(f,"name"),p_template:val(f,"template"),p_primary:val(f,"primary"),p_secondary:val(f,"secondary"),p_typography:val(f,"typography")});
 if(error)go(id,2,"Could not save branding. Only draft websites can be edited here.");
 const logo=f.get("logo");
 if(logo instanceof File&&logo.size){
  if(logo.size>5*1024*1024||!["image/jpeg","image/png","image/webp"].includes(logo.type))go(id,2,"Use a JPG, PNG or WebP logo under 5 MB.");
  const admin=getSupabaseAdmin();if(!admin)go(id,2,"Logo storage is unavailable.");
  const ext=logo.type==="image/png"?"png":logo.type==="image/webp"?"webp":"jpg";
  const path=`${id}/website-logo-${crypto.randomUUID()}.${ext}`;
  const uploaded=await admin.storage.from("booking-branding").upload(path,logo,{contentType:logo.type});
  if(uploaded.error)go(id,2,"Logo upload failed.");
  const {data:old}=await db.from("booking_settings").select("logo_path,public_slug").eq("business_id",id).maybeSingle();
  const saved=await db.from("booking_settings").upsert({business_id:id,public_slug:old?.public_slug??business.slug,logo_path:path,updated_by:user.id},{onConflict:"business_id"});
  if(saved.error){await admin.storage.from("booking-branding").remove([path]);go(id,2,"Logo could not be saved.");}
  if(old?.logo_path)await admin.storage.from("booking-branding").remove([old.logo_path]);
 }
 await db.rpc("phase2c_progress",{p_business:id,p_step:3,p_skipped:[]});
 refresh(id,business.slug);go(id,3);
}
export async function saveSetupRental(f:FormData){
 const {db,id,business}=await context(f,3);
 const price=val(f,"price"),quantity=Number(val(f,"quantity"));
 if(!/^\d{1,6}(\.\d{1,2})?$/.test(price)||!Number.isInteger(quantity))go(id,3,"Enter a valid price and quantity.");
 const {data:item,error}=await db.rpc("phase2c_create_rental",{p_business:id,p_request:val(f,"request"),p_name:val(f,"name"),p_category:val(f,"category"),p_price:Math.round(Number(price)*100),p_quantity:quantity});
 if(error||!item)go(id,3,"Rental could not be saved. Check the details.");
 const url=val(f,"photo");
 if(url){
  const admin=getSupabaseAdmin();
  let path="";try{const parsed=new URL(url);const marker="/storage/v1/object/public/inventory-images/";const at=parsed.pathname.indexOf(marker);
   if(at>=0&&parsed.origin===new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin)path=decodeURIComponent(parsed.pathname.slice(at+marker.length));
  }catch{}
  if(!admin||!new RegExp(`^${id}/[0-9a-f-]{36}/v1/display\\.webp$`,"i").test(path))go(id,3,"Rental saved; photo was invalid. Add it in inventory settings.");
  const slash=path.lastIndexOf("/"),listing=await admin.storage.from("inventory-images").list(path.slice(0,slash),{search:"display.webp"});
  if(listing.error||!listing.data?.some(o=>o.name==="display.webp"))go(id,3,"Rental saved; photo upload was not found.");
  const result=await db.rpc("replace_rental_item_images",{p_item_id:item,p_business_id:id,p_urls:[url],p_expected_updated_at:null});
  if(result.error)go(id,3,"Rental saved; photo could not be attached.");
 }
 refresh(id,business.slug);go(id,3);
}
export async function reviewSetupRental(f:FormData){
 const {db,id,business}=await context(f,3);
 const raw=val(f,"outlets");
 const {error}=await db.rpc("phase2c_review_rental",{p_business:id,p_item:val(f,"item"),p_outlets:raw===""?null:Number(raw),p_confirm:f.get("confirm")==="on",p_operator:val(f,"operator")==="yes"?true:val(f,"operator")==="no"?false:null});
 if(error)go(id,3,"Confirm safety, electrical and operator requirements. Configure required operators in rental inventory first.");
 refresh(id,business.slug);go(id,3);
}
export async function saveSetupOperations(f:FormData){
 const {db,id,business}=await context(f,4);
 const timezone=val(f,"timezone"),money=(key:string)=>{const raw=val(f,key);return /^\d{1,5}(\.\d{1,2})?$/.test(raw)?Math.round(Number(raw)*100):null;};
 const rate=money("taxRate"),mileRate=money("mileRate"),deposit=val(f,"deposit");
 if(!(timezone==="UTC"||timeZones.includes(timezone))||rate===null||rate>10000||!/^\d{1,3}(\.\d{1,2})?$/.test(deposit))go(id,4,"Review the time zone, tax rate and deposit.");
 const payload={timezone,businessCity:val(f,"city"),region:val(f,"region"),payment:val(f,"payment"),period:"calendar_day",additional:"full_price",deposit:Number(deposit),
  taxEnabled:f.get("taxEnabled")==="on",taxRate:rate,delivery:f.get("delivery")==="on",pickup:f.get("pickup")==="on",
  opens:val(f,"opens"),closes:val(f,"closes"),address:val(f,"address"),city:val(f,"cityDelivery"),state:val(f,"state").toUpperCase(),zip:val(f,"zip"),
  maxMiles:val(f,"maxMiles")?Number(val(f,"maxMiles")):null,mileRate:mileRate??0,agreement:val(f,"agreement"),
  confirmOperations:f.get("confirmOperations")==="on",confirmTax:f.get("confirmTax")==="on",confirmAgreement:f.get("confirmAgreement")==="on",
  confirmPayment:f.get("confirmPayment")==="on",confirmTimezone:f.get("confirmTimezone")==="on"};
 const {error}=await db.rpc("phase2c_save_operations",{p_business:id,p:payload});
 if(error)go(id,4,"Review confirmations, fulfillment address, agreement and payment settings.");
 await db.rpc("phase2c_progress",{p_business:id,p_step:5,p_skipped:[]});
 refresh(id,business.slug);go(id,5);
}
export async function publishSetupWebsite(f:FormData){
 const {db,id,business}=await context(f,5);
 const {error}=await db.rpc("phase2d_publish_website",{p_business:id,p_confirm:f.get("confirm")==="on",p_suggestion:suggestPlatformLabel(business.name)});
 if(error)go(id,5,"Website could not be published. Review the draft and confirm.");
 refresh(id,business.slug);revalidatePath("/sites/domain/[domain]","page");go(id,5);
}
export async function enableSetupBooking(f:FormData){
 const {db,id,business}=await context(f,5);
 if(!process.env.STRIPE_SECRET_KEY){
  const {data}=await db.from("customer_rental_setup").select("payment_mode").eq("business_id",id).maybeSingle();
  if(data?.payment_mode==="stripe")go(id,5,"Stripe is not configured.");
 }
 const {error}=await db.rpc("phase2c_enable_booking",{p_business:id,p_confirm:f.get("confirm")==="on"});
 if(error)go(id,5,"Booking needs reviewed inventory, confirmed policies, delivery settings and an eligible payment method.");
 refresh(id,business.slug);go(id,5);
}

export async function reserveSetupAddress(f:FormData){
 const {db,id,business}=await context(f,5);
 const label=val(f,"label").toLowerCase();
 const {data:available,error:checkError}=await db.rpc("phase2d_address_available",{p_business:id,p_label:label});
 if(checkError||!available)go(id,5,"That address is reserved, invalid or already in use.");
 const {error}=await db.rpc("phase2d_reserve_address",{p_business:id,p_label:label});
 if(error)go(id,5,"The address could not be reserved. Refresh and try again.");
 refresh(id,business.slug);go(id,5);
}
export async function editPublishedSetupWebsite(f:FormData){
 const {db,id,business}=await context(f,5);
 const {error}=await db.rpc("phase2d_edit_website",{p_business:id,p_heading:val(f,"heading"),
  p_subheading:val(f,"subheading"),p_about:val(f,"about"),p_confirm:f.get("confirm")==="on"});
 if(error)go(id,5,"Website changes could not be saved. Check the fields and confirm.");
 refresh(id,business.slug);go(id,5);
}
