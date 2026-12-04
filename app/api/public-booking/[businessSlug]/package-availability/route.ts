import {NextResponse} from "next/server";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {packagePreviewSchedule,summarizePackageAvailability} from "@/lib/packageAvailability";
import {previewMobileRentalAvailability} from "@/lib/mobileRentalPreview";

export async function GET(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const query=new URL(request.url).searchParams,id=query.get("id")??"";
 const send=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(!/^[a-z0-9-]{1,160}$/i.test(businessSlug)||!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
  return send({error:"Package not found."},404);
 let schedule;
 try{schedule=packagePreviewSchedule(query.get("start")??"",query.get("end")??"");}
 catch{return send({error:"Choose a valid rental start and end."},400);}
 try{
  const db=getSupabaseAdmin();
  if(!db)return send({error:"Availability is temporarily unavailable."},503);
  const settings=await loadPublicBookingSettings(businessSlug);
  if(!settings)return send({error:"Package not found."},404);
  const [pkg]=await loadPublicRentalPackages(db,settings.business_id,id);
  if(!pkg)return send({error:"Package not found."},404);
  const preview=await previewMobileRentalAvailability(db,settings.business_id,{items:pkg.items,schedule},true);
  const physical=summarizePackageAvailability(preview.packageResources??[]);
  const limits=preview.packageListingLimits??[];
  const available=preview.conflicts.length||!limits.length?0:Math.min(physical.available,...limits.map(limit=>limit.capacity));
  return send({available,timezone:preview.timezone,priceCents:pkg.priceForDate(schedule.eventDate)});
 }catch(error){
  if(error instanceof Error&&error.message==="Choose times that exist in the workspace timezone.")return send({error:error.message},400);
  console.error("Public package availability request failed",{businessSlug,error});
  return send({error:"Availability is temporarily unavailable."},503);
 }
}
