import {getSupabaseAdmin} from "./supabaseAdmin";
import {applyConfirmedNonpoweredProfiles,legacyElectricalSnapshot,reconcileOperationalElectrical} from "./electricalOperations";
import type {ElectricalSnapshot} from "./electricalRequirements";

type Line={inventory_item_id:string;quantity:number;item_name_snapshot?:string|null;inventory_items?:unknown};
// Called after job authorization. Profile reads remain scoped to the job tenant.
export async function loadOperationalElectrical(businessId:string, snapshot:ElectricalSnapshot|null,
 lines:Line[],answer:string|null,generatorSelected:boolean){
 const base=snapshot?reconcileOperationalElectrical(snapshot,lines):legacyElectricalSnapshot(lines,answer,generatorSelected);
 if(!base)return null;
 const db=getSupabaseAdmin();
 if(!db)return base;
 const ids=[...new Set(lines.map(line=>line.inventory_item_id))];
 if(!ids.length)return base;
 const {data,error}=await db.from("rental_power_profiles").select("inventory_item_id,state")
  .eq("business_id",businessId).in("inventory_item_id",ids);
 if(error)return base;
 return applyConfirmedNonpoweredProfiles(base,new Map((data??[]).map(row=>[row.inventory_item_id,row.state])));
}
