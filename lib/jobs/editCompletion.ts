import type {JobStatus} from "../jobStatusTransitions";
import {jobReturnContext} from "./rentalReturn";
import {workflowEnforced,workflowTransitions} from "./workflowPolicy";

/** Recheck policy and the current manifest before saving any edit fields. */
export async function validateEditCompletion(supabase:any,businessId:string,jobId:string,status:JobStatus,form:FormData):Promise<string|null>{
  const enforced=await workflowEnforced(supabase,businessId);
  if(!workflowTransitions(status,enforced).includes("completed"))
    return "Complete the required operational steps before completing this job.";
  const equipment=await jobReturnContext(supabase,businessId,jobId);
  if(form.get("returnOutcome")==="exception"||
    (equipment?.manifest.length&&!equipment.returned&&
      (!String(form.get("requestId")??"")||form.get("returnFingerprint")!==equipment.fingerprint)))
    return "Verify the physical equipment return before completing this job. Refresh if the equipment changed.";
  return null;
}
