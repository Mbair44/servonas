"use server";
import {requireWorkspace} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {previewMobileRentalAvailability} from "@/lib/mobileRentalPreview";
import {packagePreviewSchedule,summarizePackageAvailability} from "@/lib/packageAvailability";

export async function previewRentalPackage(slug:string,start:string,end:string,items:{inventoryItemId:string;quantity:number}[]){
 try{
  const {business,role}=await requireWorkspace(slug);
  if(!canManageBusiness(role)||business.industry_profile!=="party_rental")return {ok:false as const,error:"Package preview is restricted to rental workspace administrators."};
  const schedule=packagePreviewSchedule(start,end);
  if(!Array.isArray(items)||!items.length||items.length>50||items.some(item=>!item||typeof item.inventoryItemId!=="string"||!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(item.inventoryItemId)||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>10000)||new Set(items.map(item=>item.inventoryItemId.toLowerCase())).size!==items.length)
   return {ok:false as const,error:"Choose up to 50 different products with valid whole quantities."};
  const db=getSupabaseAdmin();
  if(!db)throw Error("Rental availability is unavailable.");
  const preview=await previewMobileRentalAvailability(db,business.id,{items,schedule},true);
  const resources=preview.packageResources??[];
  const summary=summarizePackageAvailability(resources);
  const reason=preview.conflicts[0]?.message;
  const limits=preview.packageListingLimits??[];
  const listingCapacity=limits.length?Math.min(...limits.map(limit=>limit.capacity)):0;
  const limiting=listingCapacity<summary.available?limits.filter(limit=>limit.capacity===listingCapacity).map(limit=>limit.name):summary.limiting;
  return {ok:true as const,timezone:preview.timezone,resources,capacity:Math.min(summary.capacity,listingCapacity),available:reason?0:Math.min(summary.available,listingCapacity),limiting,reason};
 }catch(error){
  return {ok:false as const,error:error instanceof Error&&/^(Choose |Rental availability)/.test(error.message)?error.message:"Package availability could not be checked."};
 }
}
