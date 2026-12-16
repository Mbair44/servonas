import {previewMobileRentalAvailability} from "./mobileRentalPreview";
import type {EquipmentQuantity} from "./electricalRequirements";
import type {ElectricalState} from "./electricalRequirements";
export type CustomerAddonEligibilityInput={businessId:string;rentalItemIds:string[];date:string;startTime:string;endTime:string;powerState?:ElectricalState;equipment?:EquipmentQuantity[];endDate?:string;allowGenerator?:boolean;generatorQuantities?:Record<string,number>};
export type GeneratorAvailabilityStatus="not_checked"|"not_configured"|"unmapped"|"incompatible"|"unavailable"|"available"|"unverified";
export type CustomerAddonEligibilityDiagnostics={generatorAvailability?:GeneratorAvailabilityStatus};
type Link={addon_id:string;inventory_item_id:string};
export function isEligibleAddon(addon:{id:string;is_power_generator?:boolean;compatibility_required?:boolean},ids:string[],applicable:Link[],compatible:Link[],powerState:ElectricalState){
 // A generator is offered only when at least one selected item is known to be
 // powered. Unknown device loads remain eligible through that powered state
 // and are separately marked for office review by the electrical snapshot.
 if(addon.is_power_generator&&powerState!=="powered")return false;
 const applies=applicable.filter(x=>x.addon_id===addon.id).map(x=>x.inventory_item_id);
 if(applies.length&&!applies.some(id=>ids.includes(id)))return false;
 if(addon.compatibility_required){
  const allowed=compatible.filter(x=>x.addon_id===addon.id).map(x=>x.inventory_item_id);
  if(!allowed.length||!ids.every(id=>allowed.includes(id)))return false;
 }
 return true;
}
export async function eligibleCustomerAddons(db:any,input:CustomerAddonEligibilityInput,diagnostics?:CustomerAddonEligibilityDiagnostics){
 if(diagnostics)diagnostics.generatorAvailability="not_checked";
 if(!input.businessId||!input.date||!input.startTime||!input.endTime||!input.rentalItemIds.length)return [];
 const {data:catalog,error}=await db.from("job_addon_catalog").select("id,business_id,name,description,public_description,image_url,default_unit_price_cents,is_taxable,tax_code,max_customer_quantity,inventory_item_id,compatibility_required,customer_visible,visibility,is_power_generator").eq("business_id",input.businessId).eq("is_active",true).eq("customer_visible",true);
 if(error){if(diagnostics)diagnostics.generatorAvailability="unverified";return [];}
 const generatorCatalog=(catalog??[]).filter((row:any)=>row.is_power_generator);
 if(diagnostics)diagnostics.generatorAvailability=generatorCatalog.length?"unavailable":"not_configured";
 const ids=(catalog??[]).map((row:any)=>row.id);
 if(!ids.length)return [];
 const [a,c,banners]=await Promise.all([
  db.from("job_addon_applicable_inventory_items").select("addon_id,inventory_item_id").eq("business_id",input.businessId).in("addon_id",ids),
  db.from("job_addon_compatible_inventory_items").select("addon_id,inventory_item_id").eq("business_id",input.businessId).in("addon_id",ids),
  db.from("rental_themed_banners").select("catalog_id").eq("business_id",input.businessId).in("catalog_id",ids)
 ]);
 if(a.error||c.error||banners.error){if(diagnostics)diagnostics.generatorAvailability="unverified";return [];}
 // The themed picker is the only public selection and price path for banners.
 // Excluding their catalog rows here prevents duplicate charges/reservations.
 const themedBannerCatalogIds=new Set((banners.data??[]).map((row:any)=>row.catalog_id));
 const eligible=(catalog??[]).filter((addon:any)=>!themedBannerCatalogIds.has(addon.id)&&addon.visibility==="public_future"&&!addon.inventory_item_id&&
  isEligibleAddon(addon,input.rentalItemIds,a.data??[],c.data??[],input.powerState??"unknown"));
 if(!input.allowGenerator||!input.equipment?.length||input.powerState!=="powered"){
  if(diagnostics)diagnostics.generatorAvailability="not_checked";
  return eligible.filter((a:any)=>!a.is_power_generator);
 }
 const generators=eligible.filter((a:any)=>a.is_power_generator).map((a:any)=>a.id);
 if(!generators.length){if(diagnostics)diagnostics.generatorAvailability=generatorCatalog.some((row:any)=>row.visibility==="public_future"&&!row.inventory_item_id)?"incompatible":"not_configured";return eligible;}
 const {data:profiles,error:profileError}=await db.from("rental_generator_profiles").select("catalog_id,inventory_item_id").eq("business_id",input.businessId).in("catalog_id",generators);
 if(profileError){if(diagnostics)diagnostics.generatorAvailability="unverified";return eligible.filter((a:any)=>!a.is_power_generator);}
 if(diagnostics&&!(profiles??[]).some((p:any)=>p.inventory_item_id))diagnostics.generatorAvailability="unmapped";
 const verified=new Set<string>();
 let physicalUnavailable=false,verificationUncertain=false;
 for(const p of profiles??[]){
  if(!p.inventory_item_id||input.equipment.some(e=>e.inventoryItemId===p.inventory_item_id))continue;
  try{
   const preview=await previewMobileRentalAvailability(db,input.businessId,{
    items:[...input.equipment,{inventoryItemId:p.inventory_item_id,quantity:input.generatorQuantities?.[p.catalog_id]??1}],
    schedule:{eventDate:input.date,eventStartTime:input.startTime,pickupDate:input.endDate??input.date,pickupTime:input.endTime}
   },true);
   if(preview.conflicts.length||preview.packageListingLimits?.some(l=>l.capacity<1)||preview.packageResources?.some(r=>r.required>r.available))physicalUnavailable=true;
   else if(preview.packageListingLimits?.length&&preview.packageResources?.length)verified.add(p.catalog_id);
   else verificationUncertain=true;
  }catch{verificationUncertain=true;}
 }
 if(diagnostics&&verified.size)diagnostics.generatorAvailability="available";
 else if(diagnostics&&verificationUncertain)diagnostics.generatorAvailability="unverified";
 else if(diagnostics&&physicalUnavailable)diagnostics.generatorAvailability="unavailable";
 return eligible.filter((a:any)=>!a.is_power_generator||verified.has(a.id));
}
