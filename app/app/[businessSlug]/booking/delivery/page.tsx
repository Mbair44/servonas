import Link from "next/link";
import {rentalDeliveryOverrideMode} from "@/lib/rentalDeliveryRuleForm";
import {WorkspaceNav} from "../../WorkspaceNav";
import {requireWorkspace} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
import {DeliverySettingsEditor} from "@/components/DeliverySettingsEditor";
import {RentalSetupServiceEditor} from "@/components/RentalSetupServiceEditor";
import {saveDeliveryFeeSettings,saveRentalDeliveryRule,saveRentalSetupService} from "../actions";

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
 <section className="workspace-panel"><h2>Rental Delivery Rules</h2>
 {(rules??[]).map((rule:any)=><p key={rule.id}><strong>{rule.name}</strong> · {rule.active?"Active":"Inactive"} · Minimum ${(Number(rule.minimum_rental_subtotal_cents)/100).toFixed(2)} · <Link href={"?rule="+rule.id}>Edit</Link></p>)}
 <p><Link href="?rule=new">Create a rule</Link></p>
 <form key={editingRule?.id??"new"} action={saveRentalDeliveryRule.bind(null,businessSlug)} className="settings-drawer-form">
 <fieldset disabled={!canEdit}>
 <input type="hidden" name="ruleId" value={editingRule?.id??""}/>
 <label>Rule name<input name="name" defaultValue={editingRule?.name??"Furniture-only delivery"}/></label>
 <label>Minimum rental subtotal<input name="minimumRentalSubtotal" type="number" min="0" step="0.01" defaultValue={Number(editingRule?.minimum_rental_subtotal_cents??0)/100}/></label>
 <label>General delivery fee<select name="deliveryFeeMode" defaultValue={rentalDeliveryOverrideMode(editingRule?.delivery_fee_override_cents)}>
 <option value="inherit">Inherit existing rate</option><option value="free">Free delivery</option><option value="custom">Custom delivery fee</option></select></label>
 <label>Custom fee<input name="deliveryFeeOverride" type="number" min="0" step="0.01" defaultValue={editingRule?.delivery_fee_override_cents==null?"":Number(editingRule.delivery_fee_override_cents)/100}/></label>
 <fieldset><legend>Rental delivery zone pricing</legend>
 {((settings?.tiers??[]) as any[]).map((tier:any,index:number)=>{
  const key=String(tier.upToMiles??index),saved=editingRule?.zone_overrides?.[key];
  return <div key={key}><label>Up to {key} miles · standard ${(Number(tier.feeCents??0)/100).toFixed(2)}
  <select name={"zoneOverride_"+key} defaultValue={rentalDeliveryOverrideMode(saved)}>
  <option value="inherit">Inherit general or base rate</option><option value="free">Free delivery</option><option value="custom">Custom delivery fee</option></select></label>
  <label>Custom fee<input name={"zoneFee_"+key} type="number" min="0" step="0.01" defaultValue={saved==null?"":Number(saved)/100}/></label></div>;
 })}</fieldset>
 <label className="settings-check"><input name="active" type="checkbox" defaultChecked={Boolean(editingRule?.active)}/>Active</label>
 <fieldset><legend>Applicable categories</legend>{categories.map(category=><label className="settings-check" key={category}>
 <input type="checkbox" name="category" value={category} defaultChecked={Boolean(editingRule?.categories?.includes(category))}/>{category}</label>)}</fieldset>
 <button className="sv-button">Save rental delivery rule</button></fieldset></form></section>
 <section className="workspace-panel rental-setup-panel"><RentalSetupServiceEditor disabled={!canEdit} action={saveRentalSetupService.bind(null,businessSlug)} settings={setup} products={setupProducts??[]} categories={categories}/></section></main></div>;
}
