import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import type {SupabaseClient} from "@supabase/supabase-js";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {JobNotificationService} from "@/lib/communications/jobNotificationService";

/** Shared final write path for web and mobile office service-job creation. */
export async function createServiceJob(input:{supabase:SupabaseClient;businessId:string;actorUserId:string;requestKey:string;payload:Record<string,unknown>;technicianIds:string[];primaryTechnicianId:string|null}){
 const {supabase,businessId,actorUserId,requestKey,payload,technicianIds,primaryTechnicianId}=input;
 const {data:existing,error:existingError}=await supabase.from("jobs").select("id").eq("business_id",businessId).eq("request_key",requestKey).maybeSingle();
 if(existingError)throw new Error("Job idempotency could not be verified.");
 if(existing)return {jobId:existing.id,duplicate:true,assignmentError:null};
 const admin=getSupabaseAdmin();if(!admin)throw new Error("Job service is unavailable.");
 const {data:rows,error}=await admin.rpc("create_service_job_with_confirmation_origin",{
  p_business:businessId,p_actor:actorUserId,p_request:requestKey,p_payload:payload,
 });
 const job=Array.isArray(rows)?rows[0]:rows;
 if(error||!job)throw new Error("The job could not be created.");
 if(job.duplicate)return {jobId:job.job_id,duplicate:true,assignmentError:null};
 job.id=job.job_id;
 if(payload.status==="confirmed")scheduleBookingPush();
 const {error:assignmentError}=await supabase.rpc("set_job_technicians",{p_job_id:job.id,p_technician_ids:technicianIds});
 // Keep the web's established behavior: a successfully created job remains
 // visible if assignment is unavailable, and notification fanout is best-effort.
 await Promise.allSettled([JobNotificationService.jobBooked(job.id),payload.status==="confirmed"?JobNotificationService.jobConfirmed(job.id):Promise.resolve(),!assignmentError&&primaryTechnicianId?JobNotificationService.technicianAssigned(job.id):Promise.resolve()]);
 return {jobId:job.id,duplicate:false,assignmentError};
}
