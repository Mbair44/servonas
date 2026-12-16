import type {SupabaseClient} from "@supabase/supabase-js";
import {electricalSnapshot,assessGenerator, type EquipmentQuantity,type GeneratorProfile,type PowerProfile,type PublicElectricalSnapshot} from "./electricalRequirements";

export async function loadElectricalSnapshot(db:SupabaseClient,businessId:string,equipment:EquipmentQuantity[],answer:string|null=null,generator?:{id:string;quantity:number}){
 const ids=[...new Set(equipment.map(i=>i.inventoryItemId))];
 const [{data:items,error},{data:profiles,error:profileError}]=await Promise.all([
  db.from("inventory_items").select("id,name,power_outlets_required,power_instructions").eq("business_id",businessId).in("id",ids),
  db.from("rental_power_profiles").select("inventory_item_id,state,devices,customer_instructions,internal_instructions").eq("business_id",businessId).in("inventory_item_id",ids)
 ]);
 if(error||profileError||items?.length!==ids.length)throw Error("Electrical requirements could not be verified.");
 const byId=new Map((profiles??[]).map(p=>[p.inventory_item_id,p as PowerProfile]));
 const snapshot=electricalSnapshot((items??[]).map(i=>({...i,profile:byId.get(i.id)})),equipment,Boolean(generator),answer);
 if(generator){
  const {data,error}=await db.from("rental_generator_profiles").select("running_watts,surge_watts,voltage,circuits").eq("business_id",businessId).eq("catalog_id",generator.id).maybeSingle();
  if(error)throw Error("Generator specifications could not be verified.");
  snapshot.generator={catalogId:generator.id,quantity:generator.quantity,specifications:data as GeneratorProfile|null};
  snapshot.assessment=assessGenerator(snapshot,data as GeneratorProfile|null,generator.quantity);
  snapshot.officeReview=snapshot.officeReview||snapshot.assessment!=="sufficient";
 }
 return snapshot;
}

// Internal instructions are only stored on the booking and returned to authorized staff.
export function publicElectricalSnapshot(snapshot:Awaited<ReturnType<typeof loadElectricalSnapshot>>):PublicElectricalSnapshot{
 return {...snapshot,items:snapshot.items.map(({internalInstructions,...item})=>item)};
}

export async function saveBookingElectricalSnapshot(db:SupabaseClient,businessId:string,bookingId:string,snapshot:unknown){
 const {error}=await db.from("bookings").update({electrical_snapshot:snapshot}).eq("business_id",businessId).eq("id",bookingId);
 if(error)throw Error("Booking electrical requirements could not be saved.");
}
