import {rentalCompletionRequestSchema,rentalReturnContextSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileJobAssignment,requireMobileWorkspace} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {completeAssignedRental,RentalCompletionError} from "@/lib/mobileRentalCompletion";
import {processCompletedJobBilling} from "@/lib/financial/recurringBilling";
import {workflowEnforced,workflowTransitions} from "@/lib/jobs/workflowPolicy";
import {changeJobStatusWorkflow} from "@/lib/jobs/changeJobStatus";
export const dynamic="force-dynamic";

async function authorize(request:Request,businessId:string,jobId:string){
 const context=await createMobileAuthorizationContext(request);
 const workspace=requireMobileWorkspace(context,businessId);
 const office=["owner","admin","manager"].includes(workspace.membershipRole);
 if(!office){
  const assignment=await requireMobileJobAssignment(context,businessId,jobId);
  if(assignment.assignmentRole!=="primary")throw new MobileApiError("FORBIDDEN","Primary technician access is required.",403);
 }
 const {data:job,error}=await context.supabase.from("jobs").select("status").eq("business_id",businessId).eq("id",jobId).eq("is_deleted",false).maybeSingle();
 if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Job access is temporarily unavailable.",503,true);
 if(!job)throw new MobileApiError("NOT_FOUND","Job not found.",404);
 const enforced=await workflowEnforced(context.supabase,businessId);
 const eligible=job.status==="completed"||workflowTransitions(job.status,enforced).includes("completed");
 return {context,job,office,workspace,eligible};
}
async function loadReturn(context:Awaited<ReturnType<typeof authorize>>["context"],businessId:string,jobId:string){
 const {data,error}=await context.supabase.rpc("rental_return_context",{p_business:businessId,p_job:jobId});
 if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Equipment verification is unavailable.",503,true);
 if(!data)return null;
 const parsed=rentalReturnContextSchema.safeParse(data);
 if(!parsed.success)throw new MobileApiError("SERVICE_UNAVAILABLE","Equipment verification is unavailable.",503,true);
 return parsed.data;
}
export async function GET(request:Request,{params}:{params:Promise<{businessId:string;jobId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,jobId}=await params;
  const {context,eligible}=await authorize(request,businessId,jobId);
  if(!eligible)return mobileSuccess({enabled:false,context:null},requestId);
  const equipment=await loadReturn(context,businessId,jobId);
  return mobileSuccess({enabled:Boolean(equipment?.manifest.length&&!equipment.returned),context:equipment},requestId);
 }catch(error){return handleMobileApiError(error,requestId);}
}
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;jobId:string}>}){
 const requestId=newMobileRequestId();
 try{
  const {businessId,jobId}=await params;
  const {context,job,office,workspace,eligible}=await authorize(request,businessId,jobId);
  if(!eligible)throw new MobileApiError("PRECONDITION_FAILED","Complete the required operational steps first.",412);
  const input=rentalCompletionRequestSchema.safeParse(await request.json().catch(()=>null));
  if(!input.success)throw new MobileApiError("VALIDATION_FAILED","Invalid equipment report.",400);
  const equipment=await loadReturn(context,businessId,jobId);
  if(!equipment||!equipment.manifest.length)throw new MobileApiError("NOT_FOUND","Equipment manifest unavailable.",404);
  try{
   const result=await completeAssignedRental({
    rpc:async(name,args)=>{
     if(office&&name==="transition_assigned_job_status_v2"){
      try{
       await changeJobStatusWorkflow({supabase:context.supabase,businessId,actorUserId:context.user.id,actorRole:workspace.membershipRole,jobId,status:"completed",expectedCurrentStatus:job.status});
       return {data:null,error:null};
      }catch{return {data:null,error:true};}
     }
     return context.supabase.rpc(name,args);
    },
    bill:async id=>{if(!office)await processCompletedJobBilling(id);},
   },businessId,jobId,String(job.status),equipment,input.data);
   return mobileSuccess(result,requestId);
  }catch(error){
   if(error instanceof RentalCompletionError)throw new MobileApiError("PRECONDITION_FAILED",error.returnRecorded?"Return recorded. Review remaining completion requirements.":"Equipment verification could not be saved. Refresh and try again.",412);
   throw error;
  }
 }catch(error){return handleMobileApiError(error,requestId);}
}
