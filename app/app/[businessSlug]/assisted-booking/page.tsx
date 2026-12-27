import {ContextHelp} from "@/components/ContextHelp";
import Link from "next/link";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadStarterUsage,usageNotice} from "@/lib/pricing/dashboardReadiness";
import {WorkspaceNav} from "../WorkspaceNav";
import {requireWorkspaceCapability,resolveWorkspaceFinancialAccess} from "@/lib/workspace";
import {canManageCustomers} from "@/lib/access";
import {OperationalAssistedBookingForm} from "@/components/OperationalAssistedBookingForm";
import {resolveCurrentSmsConsent,webBookingSmsConsentDisclosure} from "@/lib/smsConsent";
import {AssistedRentalBookingForm} from "@/components/AssistedRentalBookingForm";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
export default async function AssistedBooking({params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,workspace=await requireWorkspaceCapability(businessSlug,"job_management");
 const {supabase,business,role}=workspace;
 if(!canManageCustomers(role))return <main className="workspace-notice">Your role does not permit assisted booking creation.</main>;
 const db=getSupabaseAdmin();
 if(!db)return <p role="alert">Booking service is temporarily unavailable.</p>;
 if(!await resolveWorkspaceFinancialAccess(workspace)){
  const {data:items,error}=await db.from("inventory_items").select("id,name,allow_quantity,stock_quantity").eq("business_id",business.id).eq("active",true).order("name");
  return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content"><h1>New assisted booking</h1>{error?<p role="alert">Inventory is temporarily unavailable.</p>:<OperationalAssistedBookingForm slug={businessSlug} items={items??[]} requestKey={crypto.randomUUID()}/>}</section></main>;
 }
 const [{data:customers},{data:locations},{data:items,error:itemsError},{data:consents},{data:settings},{data:setupSettings},{data:addons,error:addonsError}]=await Promise.all([
  supabase.from("customers").select("id,first_name,last_name,email,phone,phone_normalized,sms_consent_status").eq("business_id",business.id).eq("is_deleted",false).order("last_name").limit(100),
  supabase.from("service_locations").select("customer_id,street_address,unit,city,postal_code,is_primary").eq("business_id",business.id).eq("is_deleted",false).eq("is_active",true).order("is_primary",{ascending:false}),
  db.from("inventory_items").select("id,name,category,daily_price_cents,allow_quantity,stock_quantity").eq("business_id",business.id).eq("active",true).order("name"),
  supabase.from("customer_sms_consents").select("phone_e164,status").eq("business_id",business.id),
  db.from("booking_settings").select("rental_deposit_percent").eq("business_id",business.id).maybeSingle(),
  db.from("rental_setup_service_settings").select("enabled,service_name,service_description,minimum_charge_cents,prices_by_category,product_overrides").eq("business_id",business.id).maybeSingle(),
  db.from("job_addon_catalog").select("id,name,description,default_unit_price_cents,is_taxable").eq("business_id",business.id).eq("visibility","admin_only").eq("is_active",true).order("name"),
 ]);
 const admin=(role==="owner"||role==="admin")?getSupabaseAdmin():null;
 const usage=admin?await loadStarterUsage(admin,business.id).catch(()=>null):null;
 const notice=usage?usageNotice(usage.consumed):null;
 const packages=await loadPublicRentalPackages(db,business.id).catch(()=>[]);
 const consentByPhone=new Map((consents??[]).map(row=>[row.phone_e164,row.status]));
 const options=(customers??[]).map(c=>{const sms=resolveCurrentSmsConsent({phone:c.phone_normalized,customerStatus:c.sms_consent_status,ledgerStatus:consentByPhone.get(c.phone_normalized??"")}),location=(locations??[]).find(item=>item.customer_id===c.id);return {id:c.id,label:`${c.first_name} ${c.last_name} · ${c.phone||c.email} · SMS ${sms.display}`,firstName:c.first_name??"",lastName:c.last_name??"",email:c.email??"",phone:c.phone??"",address:[location?.street_address,location?.unit].filter(Boolean).join(", "),city:location?.city??"",zip:location?.postal_code??""};});
 const percent=Number(settings?.rental_deposit_percent??25),setup=setupSettings?.enabled?{enabled:true as const,name:setupSettings.service_name,description:setupSettings.service_description,minimumChargeCents:Number(setupSettings.minimum_charge_cents??0),pricesByCategory:setupSettings.prices_by_category??{},productOverrides:setupSettings.product_overrides??{}}:null;
 return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content"><header className="epic3-header"><div><h1>New Booking</h1><p>Confirm final amounts before sending the customer’s secure deposit link.</p></div></header><ContextHelp topic="bookings" slug={businessSlug}/>{notice&&<div className="usage-notice" role="status">{notice.message} <Link href={`/app/${encodeURIComponent(businessSlug)}/setup/subscription`}>Compare plans</Link></div>}{itemsError||addonsError?<p role="alert">Booking inventory or add-ons could not be loaded. Please refresh.</p>:<AssistedRentalBookingForm googleMapsApiKey={process.env.GOOGLE_MAPS_API_KEY?process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:undefined} slug={businessSlug} items={items??[]} packages={packages.map(entry=>({id:entry.card.id,name:entry.card.name,description:entry.card.description,weekdayCents:entry.card.weekdayCents,weekendCents:entry.card.weekendCents,items:entry.items}))} customers={options} setupService={setup} addons={(addons??[]).map(addon=>({id:addon.id,name:addon.name,description:addon.description,unitPriceCents:Number(addon.default_unit_price_cents),isTaxable:addon.is_taxable}))} disclosure={webBookingSmsConsentDisclosure(business.name)} requestKey={crypto.randomUUID()} depositPercent={Number.isFinite(percent)?Math.min(100,Math.max(0,percent)):25}/>}</section></main>;
}
