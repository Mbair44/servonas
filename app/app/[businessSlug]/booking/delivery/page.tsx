import Link from "next/link";
import {RentalDeliveryRulesEditor} from "@/components/RentalDeliveryRulesEditor";
import {WorkspaceNav} from "../../WorkspaceNav";
import {requireWorkspace} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
import {DeliverySettingsEditor} from "@/components/DeliverySettingsEditor";
import {RentalSetupServiceEditor} from "@/components/RentalSetupServiceEditor";
import {saveDeliveryFeeSettings,saveRentalSetupService} from "../actions";

export default async function DeliverySettingsPage({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<{success?:string;error?:string;rule?:string}>}){
 const {businessSlug}=await params,query=await searchParams,{supabase,business,role}=await requireWorkspace(businessSlug);
 const [{data:setup},{data:setupProducts},{data:settings},{data:rules},{data:categoryRows}]=await Promise.all([
  supabase.from("rental_setup_service_settings").select("*").eq("business_id",business.id).maybeSingle(),supabase.from("inventory_items").select("id,name,category,image_url").eq("business_id",business.id).eq("active",true).order("name"),supabase.from("delivery_fee_settings").select("*").eq("business_id",business.id).maybeSingle(),supabase.from("rental_delivery_rules").select("*").eq("business_id",business.id).order("updated_at",{ascending:false}),supabase.from("inventory_items").select("category").eq("business_id",business.id).eq("active",true),
 ]);
 const editingRule=query.rule==="new"?undefined:query.rule?(rules??[]).find((rule:any)=>rule.id===query.rule):(rules??[]).find((rule:any)=>rule.active);
 if(query.rule&&query.rule!=="new"&&!editingRule)return <p>Rental delivery rule not found.</p>;
 const categories=[...new Set((categoryRows??[]).map((row:any)=>row.category).filter(Boolean))].map(String).sort(),canEdit=canManageBusiness(role);
 return <div className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><main className="epic3-content"><header className="epic3-header"><div><small>Online booking</small><h1>Delivery &amp; Service Area</h1><p>Set one simple policy and Servonas will show each customer their delivery or trip fee before payment.</p></div><Link href={`/app/${businessSlug}/booking`}>Back to booking</Link></header>{query.success&&<div className="workspace-notice success">{query.success}</div>}{query.error&&<div className="workspace-notice error">{query.error}</div>}
 <section className="workspace-panel"><div className="panel-title"><div><h2>Your delivery policy</h2><span>Choose one-way driving distance or estimated drive time without live traffic, measured from your starting address.</span></div></div><DeliverySettingsEditor disabled={!canEdit} action={saveDeliveryFeeSettings.bind(null,businessSlug)} settings={{enabled:Boolean(settings?.enabled),origin_address_line1:settings?.origin_address_line1??business.address_line1,origin_address_line2:settings?.origin_address_line2??business.address_line2,origin_city:settings?.origin_city??business.city,origin_state:settings?.origin_state??business.state,origin_postal_code:settings?.origin_postal_code??business.postal_code,pricing_method:settings?.pricing_method,free_radius_miles:settings?.free_radius_miles,per_mile_rate_cents:settings?.per_mile_rate_cents,minimum_fee_cents:settings?.minimum_fee_cents,maximum_distance_miles:settings?.maximum_distance_miles,outside_area_action:settings?.outside_area_action,long_distance_fee_cents:settings?.long_distance_fee_cents,delivery_taxable:settings?.delivery_taxable,tiers:settings?.tiers,time_tiers:settings?.time_tiers,maximum_drive_minutes:settings?.maximum_drive_minutes}}/></section>
 <RentalDeliveryRulesEditor slug={businessSlug} rules={rules??[]} selectedId={query.rule} canEdit={canEdit} categories={categories} tiers={settings?.tiers??[]}/>
 <section className="workspace-panel rental-setup-panel"><RentalSetupServiceEditor disabled={!canEdit} action={saveRentalSetupService.bind(null,businessSlug)} settings={setup} products={setupProducts??[]} categories={categories}/></section></main></div>;
}
