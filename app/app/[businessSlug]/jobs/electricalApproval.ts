"use server";
import {requireWorkspace} from "@/lib/workspace";
import {canManageCustomers} from "@/lib/access";
import {revalidatePath} from "next/cache";
export async function approveElectricalCoverage(slug:string,jobId:string,bookingId:string){
 const {supabase,business,role}=await requireWorkspace(slug);
 if(!canManageCustomers(role))throw Error("Permission denied.");
 const {data,error}=await supabase.from("bookings").select("id").eq("id",bookingId).eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(error||!data)throw Error("Booking not found.");
 const result=await supabase.rpc("approve_booking_generator_coverage",{p_business:business.id,p_booking:bookingId});
 if(result.error)throw Error("Verified generator coverage could not be approved.");
 revalidatePath(`/app/${slug}/jobs/${jobId}`);
}
