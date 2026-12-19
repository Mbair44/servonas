import { transitionJobStatusRequestSchema, transitionJobStatusResponseSchema } from "@servonas/shared";
import { changeJobStatusWorkflow, JobStatusWorkflowError } from "@/lib/jobs/changeJobStatus";
import { createMobileAuthorizationContext, MobileApiError, newMobileRequestId, requireMobileWorkspace,requireMobileJobAssignment } from "@/lib/mobileApi";
import {processCompletedJobBilling} from "@/lib/financial/recurringBilling";
import {sendRentalLifecycleSms} from "@/lib/communications/rentalLifecycleSms";
import { handleMobileApiError, mobileError, mobileSuccess } from "@/lib/mobileApiResponse";
import {jobReturnContext} from "@/lib/jobs/rentalReturn";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ businessId: string; jobId: string }> }) {
  const requestId = newMobileRequestId();
  try {
    const { businessId, jobId } = await params;
    const input = transitionJobStatusRequestSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new MobileApiError("VALIDATION_FAILED", "Provide a valid status update.", 400);
    const context = await createMobileAuthorizationContext(request);
    const workspace = requireMobileWorkspace(context, businessId);
    const requestedStatus=input.data.status;
    async function requireReturnConfirmation(){
      if(requestedStatus!=="completed")return;
      const equipment=await jobReturnContext(context.supabase,businessId,jobId);
      if(equipment?.manifest.length&&!equipment.returned)
        throw new MobileApiError("PRECONDITION_FAILED","Verify the physical equipment return using the rental completion action.",412);
    }
    // This intentionally mirrors the existing web status action's office
    // authorization. Technician lifecycle transitions remain on their
    // hardened, assignment-specific RPC path and are not exposed here.
    if (!["owner","admin","manager"].includes(workspace.membershipRole)) {
      const assignment=await requireMobileJobAssignment(context,businessId,jobId);
      if(assignment.assignmentRole!=="primary"||input.data.collectPayment!==undefined)
        throw new MobileApiError("FORBIDDEN","Primary technician access is required.",403);
      await requireReturnConfirmation();
      const {data:job,error}=await context.supabase.from("jobs").select("status").eq("business_id",businessId).eq("id",jobId).eq("is_deleted",false).maybeSingle();
      if(error||!job)throw new MobileApiError("NOT_FOUND","Job not found.",404);
      if(input.data.expectedCurrentStatus&&input.data.expectedCurrentStatus!==job.status)
        throw new MobileApiError("PRECONDITION_FAILED","This job changed. Refresh and try again.",412);
      const transition=await context.supabase.rpc("transition_assigned_job_status_v2",{p_job_id:jobId,p_status:input.data.status,p_request_id:input.data.idempotencyKey});
      if(transition.error)throw new MobileApiError("PRECONDITION_FAILED","Complete the required operational and equipment steps first.",412);
      if(!transition.data.replayed&&input.data.status==="en_route")await sendRentalLifecycleSms({jobId,type:"technician_en_route"}).catch(()=>{});
      let attention=false;
      if(!transition.data.replayed&&input.data.status==="completed"){
        const billing=await processCompletedJobBilling(jobId);
        attention=!billing.ok||billing.action==="payment_failed";
      }
      return mobileSuccess({jobId,status:input.data.status,changed:!transition.data.replayed,completionMessage:attention?"Job completed; billing needs office attention.":"Status updated.",billingRequiresAttention:attention},requestId);
    }
    await requireReturnConfirmation();
    let result;
    try {
      result = await changeJobStatusWorkflow({
        supabase: context.supabase,
        businessId,
        actorUserId: context.user.id,
        jobId,
        status: input.data.status,
        expectedCurrentStatus: input.data.expectedCurrentStatus,
        actorRole:workspace.membershipRole,
        collectPayment:input.data.collectPayment,
      });
    } catch (error) {
      if (error instanceof JobStatusWorkflowError) {
        const code = error.code === "NOT_FOUND" ? "NOT_FOUND" : error.code === "STALE" ? "PRECONDITION_FAILED" : error.code === "INVALID_STATUS" || error.code === "INVALID_TRANSITION" ? "VALIDATION_FAILED" : "SERVICE_UNAVAILABLE";
        const status = error.code === "NOT_FOUND" ? 404 : error.code === "STALE" ? 412 : error.code === "INVALID_STATUS" || error.code === "INVALID_TRANSITION" ? 400 : 503;
        throw new MobileApiError(code, error.message, status, status === 503);
      }
      throw error;
    }
    const data = transitionJobStatusResponseSchema.parse({ data: { jobId, ...result }, requestId }).data;
    return mobileSuccess(data, requestId);
  } catch (error) {
    return handleMobileApiError(error, requestId);
  }
}

const unsupported = () => mobileError(new MobileApiError("NOT_FOUND", "This method is not supported.", 405), newMobileRequestId(), { headers: { allow: "POST" } });
export const GET = unsupported;
export const PUT = unsupported;
export const PATCH = unsupported;
export const DELETE = unsupported;
