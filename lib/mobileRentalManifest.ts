import {readAuthorizedRentalManifest} from "./rentalEquipmentManifestServer";
import {loadOperationalElectrical} from "./operationalElectricalServer";
import {getSupabaseAdmin} from "./supabaseAdmin";
import type {ElectricalSnapshot} from "./electricalRequirements";

// Only call after the mobile workspace and job assignment checks. Return an
// explicit allowlist of operational fields, never booking financial snapshots.
export async function loadMobileRentalManifest(businessId:string,jobId:string){
 const manifest=await readAuthorizedRentalManifest({businessId,jobId});
 if(!manifest)return null;
 if(manifest.status!=="ready")return {status:"unavailable"} as const;
 const db=getSupabaseAdmin();
 if(!db)return {status:"unavailable"} as const;
 const {data:booking,error}=await db.from("bookings")
  .select("electrical_snapshot,power_selection,booking_items(inventory_item_id,quantity,item_name_snapshot,inventory_items(id,name,power_outlets_required,power_instructions))")
  .eq("business_id",businessId).eq("job_id",jobId).maybeSingle();
 if(error||!booking)return {status:"unavailable"} as const;
 const lines=booking.booking_items??[];
 const generators=manifest.rows.filter(row=>row.key.startsWith("generator:"))
  .map(row=>({name:row.name??row.catalogName??"Generator",quantity:row.quantity}));
 const electrical=await loadOperationalElectrical(businessId,
  booking.electrical_snapshot as unknown as ElectricalSnapshot|null,lines,booking.power_selection,generators.length>0);
 const showElectrical=electrical&&(electrical.state!=="nonpowered"||electrical.generatorSelected||generators.length>0||electrical.customerAnswer==="generator_request");
 const requirements=showElectrical?electrical.items.filter(item=>item.state!=="nonpowered").map(item=>{
  const line=lines.find(l=>l.inventory_item_id===item.id);
  const raw=line?.inventory_items;
  const listing=Array.isArray(raw)?raw[0]:raw;
  const outlets=item.legacyOutlets??listing?.power_outlets_required;
  return {name:item.name,quantity:item.quantity,state:item.state,
   outlets:typeof outlets==="number"&&Number.isSafeInteger(outlets)&&outlets>0?outlets*item.quantity:null,
   deviceCount:item.devices.length?item.devices.reduce((sum,d)=>sum+d.count,0)*item.quantity:null,
   loadSpecified:item.devices.length>0&&item.devices.every(d=>Boolean(d.voltage&&d.amps&&d.runningWatts&&d.startingWatts&&d.startingAmps)),
   instructions:item.internalInstructions??null};
 }):[];
 const requested=Boolean(generators.length||electrical?.generatorSelected||electrical?.customerAnswer==="generator_request");
 const approved=electrical?.generatorSelected&&electrical.assessment==="sufficient"&&Boolean(electrical.approval)&&!electrical.officeReview;
 return {status:"ready",rentals:(manifest.acceptedRentals??[]).map(item=>({
  name:item.name,quantity:item.quantity,resources:item.resources.map(r=>({name:r.name,quantity:r.quantity}))
 })),collection:manifest.rows.map(row=>({name:row.name??row.catalogName??"Equipment",quantity:row.quantity})),
 electrical:electrical&&showElectrical?{requirements,powerAnswer:electrical.customerAnswer==="electricity"?"available" as const:
  electrical.customerAnswer==="unsure"?"unsure" as const:electrical.customerAnswer==="generator_request"?"generator" as const:"unreported" as const,
  generatorStatus:approved?"approved" as const:requested?"unverified" as const:"not_requested" as const,
  generators,officeReview:electrical.officeReview||requirements.some(item=>item.state==="unknown")}:null} as const;
}
