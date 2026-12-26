import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import {validateAppointmentConfirmationSchedule} from "@/lib/bookingPush/appointmentOffer";
import {completionCollectionAvailable} from "@/lib/financial/completionCollectionAvailability";
import {canUseFinancialControls} from "@/lib/financial/actionAuthorization";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { JobNotificationService } from "@/lib/communications/jobNotificationService";
import { sendRentalLifecycleSms } from "@/lib/communications/rentalLifecycleSms";
import { processCompletedJobBilling } from "@/lib/financial/recurringBilling";
import {workflowEnforced,workflowTransitions} from "./workflowPolicy";
import { type JobStatus } from "@/lib/jobStatusTransitions";
import { jobStatuses } from "@/lib/jobValidation";

export class JobStatusWorkflowError extends Error {
  constructor(
    public readonly code: "NOT_FOUND" | "INVALID_STATUS" | "INVALID_TRANSITION" | "STALE" | "UPDATE_FAILED" | "BILLING_ATTENTION_REQUIRED",
    message: string,
  ) { super(message); }
}

export type ChangeJobStatusInput = {
  supabase: SupabaseClient;
  businessId: string;
  actorUserId: string;
  jobId: string;
  status: string;
  expectedCurrentStatus?: string;
  actorRole?: string;
  collectPayment?: boolean;
};

export type ChangeJobStatusResult = {
  status: JobStatus;
  changed: boolean;
  completionMessage: string;
  billingRequiresAttention: boolean;
};

/**
 * The one authoritative office job-status workflow. Callers must authorize the
 * actor for job management before invoking it. Keeping side effects here means
 * web and mobile status changes preserve their established ordering.
 */
export async function changeJobStatusWorkflow(input: ChangeJobStatusInput): Promise<ChangeJobStatusResult> {
  if (!jobStatuses.includes(input.status as JobStatus)) {
    throw new JobStatusWorkflowError("INVALID_STATUS", "Invalid status.");
  }
  const financial=input.status==="completed"&&await canUseFinancialControls(input.supabase,input.businessId,input.actorRole);
  if(input.collectPayment!==undefined&&(input.status!=="completed"||!financial))
    throw new JobStatusWorkflowError("INVALID_STATUS","Payment controls require financial permission.");
  const status = input.status as JobStatus;
  const { data: currentJob, error: currentError } = await input.supabase
    .from("jobs")
    .select("status,booking_source")
    .eq("id", input.jobId)
    .eq("business_id", input.businessId)
    .eq("is_deleted", false)
    .maybeSingle();
  if (currentError) throw new JobStatusWorkflowError("UPDATE_FAILED", "Job status could not be checked.");
  if (!currentJob) throw new JobStatusWorkflowError("NOT_FOUND", "Job not found.");
  const currentStatus = currentJob.status as JobStatus;
  if (input.expectedCurrentStatus && input.expectedCurrentStatus !== currentStatus) {
    throw new JobStatusWorkflowError("STALE", "This job changed before your update. Refresh and try again.");
  }
  const enforced=await workflowEnforced(input.supabase,input.businessId);
  if (currentStatus!==status&&!workflowTransitions(currentStatus,enforced).includes(status)) {
    throw new JobStatusWorkflowError("INVALID_TRANSITION", "That status transition is not allowed.");
  }
  // A retry after an acknowledged update is a no-op: never replay lifecycle
  // messages or completed-job billing merely because the status is unchanged.
  if (currentStatus === status) {
    return { status, changed: false, completionMessage: "Status already updated", billingRequiresAttention: false };
  }

  const now = new Date().toISOString();
  const timestamps: Record<string, string> = {};
  if (status === "arrived") timestamps.actual_arrival_at = now;
  if (status === "in_progress") timestamps.work_started_at = now;
  if (status === "completed") timestamps.work_completed_at = now;
  let updated:unknown,error:unknown;
  if(status==="confirmed"){
    const admin=getSupabaseAdmin();
    if(!admin)throw new JobStatusWorkflowError("UPDATE_FAILED","Status service is unavailable.");
    if(["assistant","missed_call_recovery"].includes(currentJob.booking_source)){
      try{await validateAppointmentConfirmationSchedule(admin,input.businessId,input.jobId);}
      catch{throw new JobStatusWorkflowError("UPDATE_FAILED","The appointment schedule could not be verified.");}
    }
    const result=await admin.rpc("confirm_registered_service_job",{
      p_business:input.businessId,p_job:input.jobId,p_actor:input.actorUserId,p_expected:currentStatus,
    });
    updated=result.data;error=result.error;
  }else{
    const result=await input.supabase.from("jobs")
      .update({ status, ...timestamps, updated_by: input.actorUserId })
      .eq("id", input.jobId).eq("business_id", input.businessId)
      .eq("is_deleted", false).eq("status", currentStatus).select("status").maybeSingle();
    updated=result.data;error=result.error;
  }
  if (error) {
    const failure=error as {code?:string;message?:string};
    console.error("Job status update rejected",{businessId:input.businessId,jobId:input.jobId,code:failure.code,message:failure.message});
    const message=failure.message??"";
    if(message.includes("Physical equipment return must be confirmed"))
      throw new JobStatusWorkflowError("UPDATE_FAILED","Verify the physical equipment return before completing this job.");
    if(message.includes("Operational steps are required")||message.includes("Operational timestamps are required")||message.includes("Rental operations and pickup checklist must be complete"))
      throw new JobStatusWorkflowError("UPDATE_FAILED","Complete the required operational steps and checklists first.");
    if(failure.code==="42501")throw new JobStatusWorkflowError("UPDATE_FAILED","You do not have permission to update this job.");
    throw new JobStatusWorkflowError("UPDATE_FAILED","The status could not be saved. Refresh the job and contact the office if the problem continues.");
  }
  if (updated===false || !updated) throw new JobStatusWorkflowError("STALE", "This job changed before your update. Refresh and try again.");

  if (status === "confirmed") {scheduleBookingPush();await JobNotificationService.jobConfirmed(input.jobId);}
  if (status === "en_route") {
    await JobNotificationService.technicianEnRoute(input.jobId);
    await sendRentalLifecycleSms({ jobId: input.jobId, type: "technician_en_route" })
      .catch(() => console.error("Rental on-the-way SMS failed", { businessId: input.businessId, jobId: input.jobId }));
  }
  if (status === "completed") {
    await Promise.allSettled([JobNotificationService.jobCompleted(input.jobId), JobNotificationService.reviewRequest(input.jobId)]);
    const chargeAvailable=financial&&await completionCollectionAvailable(input.businessId,input.jobId,input.actorRole,input.supabase);
    const billing = await processCompletedJobBilling(input.jobId,financial&&input.collectPayment===false
      ?{completionCollection:"defer"}:financial&&(chargeAvailable||input.collectPayment===true)?{completionCollection:"charge"}:{});
    if (!billing.ok || ["payment_failed","unauthorized"].includes(billing.action??"")) {
      console.error("Completed job requires billing attention", { businessId: input.businessId, jobId: input.jobId, reason: billing.error });
      return { status, changed: true, completionMessage: "The job is complete, but the remaining-balance invoice could not be finalized.", billingRequiresAttention: true };
    }
    return { status, changed: true, completionMessage: billing.action === "paid" ? "Job completed and the remaining balance was paid." : billing.action==="deferred" ? "Job completed. Payment collection was deferred." : billing.action==="scheduled" ? "Job completed. Payment remains scheduled." : "Job completed. Billing was processed.", billingRequiresAttention: false };
  }
  return { status, changed: true, completionMessage: "Status updated", billingRequiresAttention: false };
}
