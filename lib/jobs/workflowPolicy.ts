import {availableJobTransitions,type JobStatus} from "../jobStatusTransitions";

export const workflowRoles=["owner","admin","manager","staff","technician"] as const;
export const activeCompletionStatuses=["dispatched","en_route","arrived","in_progress"];

export async function workflowEnforced(supabase:any,businessId:string):Promise<boolean>{
 const {data,error}=await supabase.rpc("job_workflow_enforced",{p_business:businessId});
 if(error)throw new Error("Job workflow settings could not be verified.");
 return data===true;
}
export function workflowTransitions(status:JobStatus,enforced:boolean):JobStatus[]{
 const next=availableJobTransitions(status).filter(s=>!(enforced&&s==="completed"&&status!=="in_progress"));
 return !enforced&&activeCompletionStatuses.includes(status)&&!next.includes("completed")?[...next,"completed"]:next;
}
export function technicianWorkflowTransitions(status:JobStatus,enforced:boolean):JobStatus[]{
 const next:Partial<Record<JobStatus,JobStatus>>={dispatched:"en_route",en_route:"arrived",arrived:"in_progress",in_progress:"completed"};
 const transitions:JobStatus[]=next[status]?[next[status]!]:[];
 if(!enforced&&activeCompletionStatuses.includes(status)&&!transitions.includes("completed"))transitions.push("completed");
 return transitions;
}
