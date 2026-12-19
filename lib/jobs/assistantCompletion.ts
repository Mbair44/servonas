import {workflowEnforced,workflowTransitions} from "./workflowPolicy";
import {confirmJobReturn,jobReturnContext} from "./rentalReturn";
import {completeJobWorkflow} from "./completeJob";

type Actor={supabase:any;business:{id:string};user:{id:string};role:string};
export async function prepareAssistantCompletion(actor:Actor,jobId:string){
 const {data:job,error}=await actor.supabase.from("jobs").select("id,status,title,customer_id")
  .eq("business_id",actor.business.id).eq("id",jobId).eq("is_deleted",false).maybeSingle();
 if(error||!job)throw new Error("That job was not found in this workspace.");
 if(job.status==="completed")return {job,pendingAction:null};
 if(!workflowTransitions(job.status,await workflowEnforced(actor.supabase,actor.business.id)).includes("completed"))
  throw new Error("Complete the required operational steps first.");
 const equipment=await jobReturnContext(actor.supabase,actor.business.id,jobId);
 if(equipment?.hasException&&!equipment.returned)throw new Error("Resolve the equipment exception on the job page first.");
 if(equipment?.manifest.length&&!equipment.returned){
  const items=equipment.manifest.map(item=>`${item.quantity} × ${item.name}`).join(", ");
  const summary=`Confirm that all equipment for ${job.title} has physically returned (${items}) and complete the job?`;
  return {job,pendingAction:{actionType:"completeRentalJob",payload:{jobId,fingerprint:equipment.fingerprint,summary},summary,entityType:"job",entityId:jobId}};
 }
 return {job,pendingAction:null};
}
export async function confirmAssistantCompletion(actor:Actor,jobId:string,fingerprint:string,requestId:string){
 const prepared=await prepareAssistantCompletion(actor,jobId);
 if(prepared.job.status!=="completed"&&prepared.pendingAction){
  if(prepared.pendingAction.payload.fingerprint!==fingerprint)throw new Error("The equipment changed. Request a new confirmation.");
  await confirmJobReturn(actor.supabase,actor.business.id,jobId,fingerprint,requestId);
 }
 return completeJobWorkflow({supabase:actor.supabase,businessId:actor.business.id,userId:actor.user.id,actorRole:actor.role,jobId});
}
