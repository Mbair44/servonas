import type {SupabaseClient} from "@supabase/supabase-js";
import {JobNotificationService} from "@/lib/communications/jobNotificationService";

/** Shared final write path for web and mobile office service-job creation. */
export async function createServiceJob(input:{supabase:SupabaseClient;businessId:string;actorUserId:string;requestKey:string;payload:Record<string,unknown>;technicianIds:string[];primaryTechnicianId:string|null}){
 const {supabase,businessId,actorUserId,requestKey,payload,technicianIds,primaryTechnicianId}=input;
 const {data:existing,error:existingError}=await supabase.from("jobs").select("id").eq("business_id",businessId).eq("request_key",requestKey).maybeSingle();
 if(existingError)throw new Error("Job idempotency could not be verified.");
 if(existing)return {jobId:existing.id,duplicate:true,assignmentError:null};
 const {data:job,error}=await supabase.from("jobs").insert({...payload,business_id:businessId,request_key:requestKey,created_by:actorUserId,updated_by:actorUserId}).select("id").single();
 if(error||!job){if(error?.code==="23505"){const {data:winner}=await supabase.from("jobs").select("id").eq("business_id",businessId).eq("request_key",requestKey).maybeSingle();if(winner)return {jobId:winner.id,duplicate:true,assignmentError:null};}throw new Error("The job could not be created.");}
 const {error:assignmentError}=await supabase.rpc("set_job_technicians",{p_job_id:job.id,p_technician_ids:technicianIds});
 // Keep the web's established behavior: a successfully created job remains
 // visible if assignment is unavailable, and notification fanout is best-effort.
 await Promise.allSettled([JobNotificationService.jobBooked(job.id),payload.status==="confirmed"?JobNotificationService.jobConfirmed(job.id):Promise.resolve(),!assignmentError&&primaryTechnicianId?JobNotificationService.technicianAssigned(job.id):Promise.resolve()]);
 return {jobId:job.id,duplicate:false,assignmentError};
}
