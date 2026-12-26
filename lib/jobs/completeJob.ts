import type {JobStatus} from "../jobStatusTransitions.ts";
import {workflowEnforced,workflowTransitions} from "./workflowPolicy";
import {jobReturnContext} from "./rentalReturn";
import {JobNotificationService} from "../communications/jobNotificationService.ts";
import {canUseFinancialControls} from "../financial/actionAuthorization";
import {completionCollectionAvailable} from "../financial/completionCollectionAvailability.ts";
import {processCompletedJobBilling} from "../financial/recurringBilling.ts";

/** Shared completion workflow for UI/Assistant callers. The caller supplies an already authenticated tenant client. */
export async function completeJobWorkflow(input:{supabase:any;businessId:string;userId:string;jobId:string;actorRole?:string}){
 const {data:job,error}=await input.supabase.from("jobs").select("id,status,customer_id,title").eq("id",input.jobId).eq("business_id",input.businessId).eq("is_deleted",false).maybeSingle();
 if(error||!job)throw new Error("That job was not found in this workspace.");
 if(job.status==="completed"){
  return{job,alreadyCompleted:true,billing:null};
 }
 if(!workflowTransitions(job.status as JobStatus,await workflowEnforced(input.supabase,input.businessId)).includes("completed"))throw new Error("Complete the required operational steps first.");
 const equipment=await jobReturnContext(input.supabase,input.businessId,job.id);
 if(equipment?.manifest.length&&!equipment.returned)throw new Error("Confirm physical equipment return on the job page before completing this rental.");
 const {data:updated,error:updateError}=await input.supabase.from("jobs").update({status:"completed",work_completed_at:new Date().toISOString(),updated_by:input.userId}).eq("id",job.id).eq("business_id",input.businessId).eq("status",job.status).eq("is_deleted",false).select("id").maybeSingle();
 if(updateError||!updated)throw new Error("The job status could not be updated.");
 await Promise.allSettled([JobNotificationService.jobCompleted(job.id),JobNotificationService.reviewRequest(job.id)]);
 const charge=Boolean(await canUseFinancialControls(input.supabase,input.businessId,input.actorRole)&&await completionCollectionAvailable(input.businessId,job.id,input.actorRole,input.supabase));
 const billing=await processCompletedJobBilling(job.id,charge?{completionCollection:"charge"}:{});
 if(!billing.ok||["payment_failed","unauthorized"].includes(billing.action??""))throw new Error("The job was completed, but its remaining payment needs office attention.");
 return{job:{...job,status:"completed"},alreadyCompleted:false,billing};
}
