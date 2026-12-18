import {rentalCompletionRequestSchema,rentalReturnContextSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId,requireMobileJobAssignment} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {completeAssignedRental,RentalCompletionError} from "@/lib/mobileRentalCompletion";
import {processCompletedJobBilling} from "@/lib/financial/recurringBilling";

export const dynamic="force-dynamic";
// Disabled by default. Enabling requires separate release approval.
const enabled=()=>process.env.P0_MOBILE_RENTAL_COMPLETION_ENABLED==="true";

async function authorize(request:Request,businessId:string,jobId:string){
  const context=await createMobileAuthorizationContext(request);
  const assignment=await requireMobileJobAssignment(context,businessId,jobId);
  if(assignment.assignmentRole!=="primary")throw new MobileApiError("FORBIDDEN","Primary technician access is required.",403);
  const {data:job,error}=await context.supabase.from("jobs").select("status")
    .eq("business_id",businessId).eq("id",jobId).eq("is_deleted",false).maybeSingle();
  if(error)throw new MobileApiError("SERVICE_UNAVAILABLE","Job access is temporarily unavailable.",503,true);
  if(!job)throw new MobileApiError("NOT_FOUND","Job not found.",404);
  return {context,job};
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
    const {context,job}=await authorize(request,businessId,jobId);
    if(!enabled()||job.status!=="in_progress")return mobileSuccess({enabled:false,context:null},requestId);
    const equipment=await loadReturn(context,businessId,jobId);
    return mobileSuccess({enabled:Boolean(equipment?.manifest.length),context:equipment},requestId);
  }catch(error){return handleMobileApiError(error,requestId);}
}
export async function POST(request:Request,{params}:{params:Promise<{businessId:string;jobId:string}>}){
  const requestId=newMobileRequestId();
  try{
    const {businessId,jobId}=await params;
    const {context,job}=await authorize(request,businessId,jobId);
    if(!enabled())throw new MobileApiError("FORBIDDEN","Equipment completion is not enabled.",403);
    const input=rentalCompletionRequestSchema.safeParse(await request.json().catch(()=>null));
    if(!input.success)throw new MobileApiError("VALIDATION_FAILED","Invalid equipment report.",400);
    const equipment=await loadReturn(context,businessId,jobId);
    if(!equipment||!equipment.manifest.length)throw new MobileApiError("NOT_FOUND","Equipment manifest unavailable.",404);
    try{
      const result=await completeAssignedRental({
        rpc:(name,args)=>context.supabase.rpc(name,args),
        bill:async id=>{const result=await processCompletedJobBilling(id);if(!result.ok)console.error("Completion billing requires review",{businessId,jobId});},
      },businessId,jobId,String(job.status),equipment,input.data);
      return mobileSuccess(result,requestId);
    }catch(error){
      if(error instanceof RentalCompletionError){
        const message=error.returnRecorded?"Return recorded. Existing completion requirements must still be satisfied."
          :error.code==="CONTEXT"?"The job or equipment changed. Refresh and try again."
          :"The equipment report could not be saved. Refresh and try again.";
        throw new MobileApiError("PRECONDITION_FAILED",message,412);
      }
      throw error;
    }
  }catch(error){return handleMobileApiError(error,requestId);}
}
