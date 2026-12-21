import {assignmentContextSchema,assignmentRequestSchema,assignmentResultSchema,assignmentTargetSchema,uuidSchema} from "@servonas/shared";
import {createMobileAuthorizationContext,MobileApiError,newMobileRequestId} from "@/lib/mobileApi";
import {handleMobileApiError,mobileSuccess} from "@/lib/mobileApiResponse";
import {authorizeAssignment,checkAssignmentAvailability,loadAssignmentContext,saveTechnicianAssignment} from "@/lib/mobileTechnicianAssignment";

export const dynamic="force-dynamic";
type Params={params:Promise<{businessId:string;jobId:string}>};
async function resolve(params:Params["params"],request:Request){
  const {businessId,jobId}=await params;
  if(!uuidSchema.safeParse(businessId).success||!uuidSchema.safeParse(jobId).success)throw new MobileApiError("VALIDATION_FAILED","Invalid job.",400);
  const context=await createMobileAuthorizationContext(request);
  await authorizeAssignment(context,businessId);
  return {context,businessId,jobId};
}
export async function GET(request:Request,{params}:Params){
  const requestId=newMobileRequestId();
  try{const {context,businessId,jobId}=await resolve(params,request);
    const query=new URL(request.url).searchParams;
    if(query.has("technicianId")||query.has("target")){
      const technician=uuidSchema.safeParse(query.get("technicianId")),target=assignmentTargetSchema.safeParse(query.get("target"));
      if(!technician.success||!target.success)throw new MobileApiError("VALIDATION_FAILED","Invalid availability request.",400);
      return mobileSuccess(await checkAssignmentAvailability(context.supabase,businessId,jobId,target.data,technician.data),requestId);
    }
    return mobileSuccess(assignmentContextSchema.parse(await loadAssignmentContext(context.supabase,businessId,jobId)),requestId);
  }catch(error){return handleMobileApiError(error,requestId);}
}
export async function POST(request:Request,{params}:Params){
  const requestId=newMobileRequestId();
  try{
    const input=assignmentRequestSchema.safeParse(await request.json().catch(()=>null));
    if(!input.success)throw new MobileApiError("VALIDATION_FAILED","Invalid assignment request.",400);
    const {context,businessId,jobId}=await resolve(params,request);
    return mobileSuccess(assignmentResultSchema.parse(await saveTechnicianAssignment(context.supabase,businessId,jobId,input.data)),requestId);
  }catch(error){return handleMobileApiError(error,requestId);}
}
