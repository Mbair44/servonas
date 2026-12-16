import {previewMobileRentalAvailability} from "./mobileRentalPreview";
import type {EquipmentQuantity} from "./electricalRequirements";
import type {ElectricalState} from "./electricalRequirements";
export type CustomerAddonEligibilityInput={businessId:string;rentalItemIds:string[];date:string;startTime:string;endTime:string;powerState?:ElectricalState;equipment?:EquipmentQuantity[];endDate?:string;allowGenerator?:boolean;generatorQuantities?:Record<string,number>};
type Link={addon_id:string;inventory_item_id:string};
export function isEligibleAddon(addon:{id:string;is_power_generator?:boolean;compatibility_required?:boolean},ids:string[],applicable:Link[],compatible:Link[],powerState:ElectricalState){
 if(addon.is_power_generator&&powerState!=="powered")return false;
 const applies=applicable.filter(x=>x.addon_id===addon.id).map(x=>x.inventory_item_id);
 if(applies.length&&!applies.some(id=>ids.includes(id)))return false;
 if(addon.compatibility_required){
  const allowed=compatible.filter(x=>x.addon_id===addon.id).map(x=>x.inventory_item_id);
  if(!allowed.length||!ids.every(id=>allowed.includes(id)))return false;
 }
 return true;
}
export async function eligibleCustomerAddons(db:any,input:CustomerAddonEligibilityInput){
 if(!input.businessId||!input.date||!input.startTime||!input.endTime||!input.rentalItemIds.length)return [];
 const {data:catalog,error}=await db.from("job_addon_catalog").select("id,business_id,name,description,public_description,image_url,default_unit_price_cents,is_taxable,max_customer_quantity,inventory_item_id,compatibility_required,customer_visible,visibility,is_power_generator").eq("business_id",input.businessId).eq("is_active",true).eq("customer_visible",true);
 if(error)return [];
 const ids=(catalog??[]).map((row:any)=>row.id);
 if(!ids.length)return [];
 const [a,c]=await Promise.all([
  db.from("job_addon_applicable_inventory_items").select("addon_id,inventory_item_id").eq("business_id",input.businessId).in("addon_id",ids),
  db.from("job_addon_compatible_inventory_items").select("addon_id,inventory_item_id").eq("business_id",input.businessId).in("addon_id",ids)
 ]);
 if(a.error||c.error)return [];
 const eligible=(catalog??[]).filter((addon:any)=>addon.visibility==="public_future"&&!addon.inventory_item_id&&
  isEligibleAddon(addon,input.rentalItemIds,a.data??[],c.data??[],input.powerState??"unknown"));
 if(!input.allowGenerator||!input.equipment?.length)return eligible.filter((a:any)=>!a.is_power_generator);
 const generators=eligible.filter((a:any)=>a.is_power_generator).map((a:any)=>a.id);
 if(!generators.length)return eligible;
 const {data:profiles,error:profileError}=await db.from("rental_generator_profiles").select("catalog_id,inventory_item_id").eq("business_id",input.businessId).in("catalog_id",generators);
 if(profileError)return eligible.filter((a:any)=>!a.is_power_generator);
 const verified=new Set<string>();
 for(const p of profiles??[]){
  if(!p.inventory_item_id||input.equipment.some(e=>e.inventoryItemId===p.inventory_item_id))continue;
  try{
   const preview=await previewMobileRentalAvailability(db,input.businessId,{
    items:[...input.equipment,{inventoryItemId:p.inventory_item_id,quantity:input.generatorQuantities?.[p.catalog_id]??1}],
    schedule:{eventDate:input.date,eventStartTime:input.startTime,pickupDate:input.endDate??input.date,pickupTime:input.endTime}
   },true);
   if(!preview.conflicts.length&&preview.packageListingLimits?.every(l=>l.capacity>=1)&&preview.packageResources?.length&&preview.packageResources.every(r=>r.required<=r.available))verified.add(p.catalog_id);
  }catch{/* Unverified inventory is never offered. */}
 }
 return eligible.filter((a:any)=>!a.is_power_generator||verified.has(a.id));
}
