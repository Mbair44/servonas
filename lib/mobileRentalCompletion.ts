import type {RentalCompletionRequest,RentalReturnContext} from "@servonas/shared";

type RpcResult={data:any;error:any};
type Dependencies={
  rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<RpcResult>;
  bill:(jobId:string)=>Promise<unknown>;
};
export class RentalCompletionError extends Error {
  constructor(public readonly code:"CONTEXT"|"RETURN"|"COMPLETION",public readonly returnRecorded=false){
    super(code);
  }
}

/** Call only after workspace and active technician assignment authorization. */
export async function completeAssignedRental(
  deps:Dependencies,businessId:string,jobId:string,status:string,
  context:RentalReturnContext,input:RentalCompletionRequest,
){
  if(!["dispatched","en_route","arrived","in_progress","completed"].includes(status)||context.fingerprint!==input.fingerprint)
    throw new RentalCompletionError("CONTEXT");
  // A completed retry must not create fresh exception evidence.
  if(status==="completed"&&input.outcome==="exception")throw new RentalCompletionError("CONTEXT");
  if(!context.returned||input.outcome==="exception"){
    const result=await deps.rpc("record_rental_return",{
      p_business:businessId,p_job:jobId,p_request:input.requestId,p_fingerprint:input.fingerprint,
      p_outcome:input.outcome,p_items:input.outcome==="exception"?input.items:null,
    });
    if(result.error)throw new RentalCompletionError("RETURN");
  }
  if(input.outcome==="exception")return {outcome:"exception_recorded" as const};
  if(status!=="completed"){
    // This existing RPC retains every status, assignment and checklist guard.
    const transition=await deps.rpc("transition_assigned_job_status_v2",{
      p_job_id:jobId,p_status:"completed",p_request_id:input.requestId,
    });
    if(transition.error)throw new RentalCompletionError("COMPLETION",true);
  }
  // A post-completion return reconciliation must never trigger a new charge.
  // The canonical billing receipt protects concurrent transition retries.
  if(status!=="completed"){
    try{await deps.bill(jobId);}catch{console.error("Rental completion billing requires review",{businessId,jobId});}
  }
  return {outcome:"completed" as const};
}
