"use server";
import { randomUUID } from "node:crypto";
import {mixedBookingChangeMessage} from "@/lib/rentalBookingPresentation";
import {isAuthorizedMixedBookingJob as isMixedBookingJob} from "@/lib/jobs/verifiedMixedBooking";
import {jobAssignmentErrorMessage} from "@/lib/jobAssignmentErrors";
import {validateRentalPromo,type DiscountSnapshot} from "@/lib/discounts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canManageCustomers,canManageFinancials } from "@/lib/access";
import { JobNotificationService } from "@/lib/communications/jobNotificationService";
import { sendRentalLifecycleSms } from "@/lib/communications/rentalLifecycleSms";
import { sendInvoiceFinancialEmail } from "@/lib/communications/invoiceEmailService";
import { sendBookingPaymentReceiptEmail } from "@/lib/communications/bookingPaymentReceiptEmailService";
import {prepareCompletedPaymentRetry} from "@/lib/financial/prepareCompletedPaymentRetry";
import {processCompletedJobBilling} from "@/lib/financial/recurringBilling";
import { zonedDateTimeToUtc } from "@/lib/bookingTime";
import {compareJobEditSchedule,type JobScheduleSnapshot} from "@/lib/jobs/editSchedule";
import { checkChangedJobSchedule, validateTechnicianAssignmentConflict } from "@/lib/jobScheduling";
import { jobPriorities, jobStatuses, nonNegativeMoney, paymentStatuses, validateJobTimes } from "@/lib/jobValidation";
import { canTransitionJob, type JobStatus } from "@/lib/jobStatusTransitions";
import { requireWorkspaceCapability, requireFinancialWorkspaceCapability } from "@/lib/workspace";
import {applyAssistedBookingAttribution} from "@/lib/assistedBookingAttribution";
import {jobMarketingSource} from "@/lib/jobMarketingSource";
import {confirmJobReturn,jobReturnContext,recordJobReturnReport} from "@/lib/jobs/rentalReturn";
import {workflowEnforced,workflowTransitions} from "@/lib/jobs/workflowPolicy";
import {validateEditCompletion} from "@/lib/jobs/editCompletion";
import { changeJobStatusWorkflow, JobStatusWorkflowError } from "@/lib/jobs/changeJobStatus";
import {createServiceJob} from "@/lib/jobs/createServiceJob";
import {resolveWorkspaceFinancialAccess} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {preserveLinkedBookingFinancialSnapshot,restoreStoredPaymentStatus,validateLinkedBookingPricingMode} from "@/lib/linkedBookingFinancialProtection";
import {saveAuthorizedRentalManifestProgress} from "@/lib/rentalEquipmentManifestServer";
import {parseJobAddonPriceCents} from "@/lib/jobAddonPrice";
import {validStripeTaxCode} from "@/lib/stripeTaxCodes";

export type JobActionState = { error?: string; warning?: string; fieldErrors?: Record<string, string>; values?: Record<string, string>; technicianIds?: string[] };
const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();
const valuesFrom = (formData: FormData) => Object.fromEntries(
  [...formData.entries()].filter(([, value]) => typeof value === "string"),
) as Record<string, string>;
const technicianIdsFrom = (formData: FormData) => {
  const selected=[...new Set(formData.getAll("technicianIds").map(String).filter(Boolean))];
  const legacy=text(formData,"technicianId");
  return selected.length||formData.has("technicianIds")?selected:legacy?[legacy]:[];
};
const localDate = (value: string, timeZone: string) => {
  if (!value) return null;
  const [date, time] = value.split("T");
  if (!date || !time) return null;
  const parsed = zonedDateTimeToUtc(date, time.slice(0, 5), timeZone);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

async function ownedRecord(
  supabase: Awaited<ReturnType<typeof requireWorkspaceCapability>>["supabase"],
  table: "customers" | "service_locations" | "services" | "technician_profiles",
  id: string,
  businessId: string,
) {
  if (!id) return null;
  const fields = table === "service_locations" ? "id,customer_id,street_address,unit,city,state,postal_code" : "id";
  let query = supabase.from(table).select(fields).eq("id", id).eq("business_id", businessId);
  if (table !== "technician_profiles") query = query.eq("is_deleted", false);
  else query = query.eq("is_active", true).eq("is_technician", true).eq("can_be_assigned_jobs", true);
  const { data } = await query.maybeSingle();
  return data as { id: string; customer_id?: string; street_address?: string | null; unit?: string | null; city?: string | null; state?: string | null; postal_code?: string | null } | null;
}

export async function prepareJob(
  formData: FormData,
  context: Awaited<ReturnType<typeof requireWorkspaceCapability>>,
  excludeJobId?: string,
  allowMinimumNoticeOverride = false,
  existingSchedule?: {job: JobScheduleSnapshot; technicianIds: string[]},
) {
  const { supabase, business } = context;
  const values = valuesFrom(formData);
  const errors: Record<string, string> = {};
  const title = text(formData, "title");
  const customerId = text(formData, "customerId");
  const locationId = text(formData, "serviceLocationId");
  const serviceId = text(formData, "serviceId");
  const technicianIds = technicianIdsFrom(formData);
  const technicianId = technicianIds[0] ?? "";
  const scheduleCommitment=text(formData,"scheduleCommitment")==="flexible"?"flexible":"fixed";
  const isReturnVisit=formData.get("isReturnVisit")==="on",returnVisitForJobId=isReturnVisit?text(formData,"returnVisitForJobId"):"";
  const startsAt = localDate(text(formData, "startsAt"), business.timezone);
  const endsAt = localDate(text(formData, "endsAt"), business.timezone);
  // Flexible edit forms omit the disabled arrival fields. Preserve an existing
  // flexible window rather than treating its omission as a reschedule.
  const retainedWindow = scheduleCommitment==="flexible" && existingSchedule?.job.schedule_commitment==="flexible"
    ? existingSchedule.job : undefined;
  const arrivalStart = formData.has("arrivalWindowStart") ? localDate(text(formData, "arrivalWindowStart"), business.timezone)
    : retainedWindow?.arrival_window_start ? new Date(retainedWindow.arrival_window_start) : null;
  const arrivalEnd = formData.has("arrivalWindowEnd") ? localDate(text(formData, "arrivalWindowEnd"), business.timezone)
    : retainedWindow?.arrival_window_end ? new Date(retainedWindow.arrival_window_end) : null;
  const scheduleComparison = compareJobEditSchedule(existingSchedule?.job, {
    starts_at: startsAt, ends_at: endsAt, arrival_window_start: arrivalStart,
    arrival_window_end: arrivalEnd, schedule_commitment: scheduleCommitment,
  }, existingSchedule?.technicianIds ?? [], technicianIds, business.timezone);
  const effectiveDate = (value:string|null) => value ? new Date(value) : null;
  const effectiveStart = effectiveDate(scheduleComparison.values.starts_at);
  const effectiveEnd = effectiveDate(scheduleComparison.values.ends_at);
  const effectiveArrivalStart = effectiveDate(scheduleComparison.values.arrival_window_start);
  const effectiveArrivalEnd = effectiveDate(scheduleComparison.values.arrival_window_end);
  if (!title) errors.title = "Enter a job title.";
  if (!customerId) errors.customerId = "Choose a customer.";
  const timeError = validateJobTimes(effectiveStart, effectiveEnd, effectiveArrivalStart, effectiveArrivalEnd);
  if (timeError) {
    if (startsAt && !endsAt) errors.endsAt = timeError;
    else if (!startsAt && endsAt) errors.startsAt = timeError;
    else if (arrivalStart && !arrivalEnd) errors.arrivalWindowEnd = timeError;
    else if (!arrivalStart && arrivalEnd) errors.arrivalWindowStart = timeError;
    else if (startsAt && endsAt && endsAt <= startsAt) errors.endsAt = timeError;
    else if (arrivalStart && arrivalEnd && arrivalEnd < arrivalStart) errors.arrivalWindowEnd = timeError;
    else errors.startsAt = timeError;
  }
  const subtotal = nonNegativeMoney(text(formData, "subtotal"));
  const tax = nonNegativeMoney(text(formData, "taxAmount"));
  let discount = nonNegativeMoney(text(formData, "discountAmount"));
  if (subtotal === null || tax === null || discount === null) errors.money = "Amounts cannot be negative.";
  const status = text(formData, "status");
  const priority = text(formData, "priority");
  const paymentStatus = text(formData, "paymentStatus");
  if (!jobStatuses.includes(status as typeof jobStatuses[number])) errors.status = "Choose a valid status.";
  if (!jobPriorities.includes(priority as typeof jobPriorities[number])) errors.priority = "Choose a valid priority.";
  if (!paymentStatuses.includes(paymentStatus as typeof paymentStatuses[number])) errors.paymentStatus = "Choose a valid payment status.";
  if (Object.keys(errors).length) return { error: "Please correct the highlighted fields.", errors, values, technicianIds };

  const [customer, location, service, technicianRows] = await Promise.all([
    ownedRecord(supabase, "customers", customerId, business.id),
    ownedRecord(supabase, "service_locations", locationId, business.id),
    ownedRecord(supabase, "services", serviceId, business.id),
    technicianIds.length && scheduleComparison.assignmentChanged ? supabase.from("assignable_technician_directory_v1").select("id").eq("business_id", business.id).eq("is_active", true).eq("is_technician", true).eq("can_be_assigned_jobs", true).in("id", technicianIds) : Promise.resolve({ data: [] }),
  ]);
  if (!customer) errors.customerId = "Customer does not belong to this business.";
  if (locationId && (!location || location.customer_id !== customerId)) errors.serviceLocationId = "Location does not belong to this customer.";
  if (serviceId && !service) errors.serviceId = "Service does not belong to this business.";
  if (scheduleComparison.assignmentChanged && (technicianRows.data?.length ?? 0) !== technicianIds.length) errors.technicianIds = "One or more technicians are not assignable.";
  if (Object.keys(errors).length) return { error: "One or more selections are invalid.", errors, values, technicianIds };
  if(returnVisitForJobId){
    const {data:originalJob}=await supabase.from("jobs").select("id,customer_id,starts_at").eq("business_id",business.id).eq("id",returnVisitForJobId).eq("is_deleted",false).maybeSingle();
    if(!originalJob||originalJob.customer_id!==customerId||originalJob.id===excludeJobId||(startsAt&&originalJob.starts_at&&new Date(originalJob.starts_at)>=startsAt))return {error:"Choose an earlier job for the same customer.",errors:{returnVisitForJobId:"The original job must be an earlier job for this customer."},values};
  }
  const schedulingCheck = await checkChangedJobSchedule({
    supabase, businessId: business.id, timeZone: business.timezone,
    startsAt:effectiveStart, endsAt:effectiveEnd, arrivalWindowStart:effectiveArrivalStart, arrivalWindowEnd:effectiveArrivalEnd,
    technicianIds, excludeJobId, scheduleCommitment,
    needsAvailabilityCheck: scheduleComparison.needsAvailabilityCheck,
  });
  if(schedulingCheck&&!schedulingCheck.available){
    const schedulingMessage=schedulingCheck.message??"The requested schedule is unavailable.";
    const isMinimumNotice=schedulingMessage==="The requested time does not meet the minimum scheduling notice.";
    if(!(allowMinimumNoticeOverride&&isMinimumNotice&&text(formData,"overrideMinimumNotice")==="true")){
      if(allowMinimumNoticeOverride&&isMinimumNotice)return {warning:schedulingMessage,values,technicianIds};
      return {error:schedulingMessage,errors:{startsAt:schedulingMessage},values,technicianIds};
    }
  }
  let discountSnapshot:DiscountSnapshot|null|undefined;
  let promoCode=text(formData,"promoCode");
  const {data:existingPrice}=excludeJobId?await supabase.from("jobs").select("subtotal,discount_amount,discount_snapshot").eq("id",excludeJobId).eq("business_id",business.id).maybeSingle():{data:null};
  if(!promoCode&&existingPrice?.discount_snapshot&&Number(existingPrice.subtotal)!==subtotal)promoCode=existingPrice.discount_snapshot.code;
  if(promoCode){
    const promo=await validateRentalPromo(supabase,{businessId:business.id,code:promoCode,customerId,excludeJobId,items:[{id:"office_rental_subtotal",quantity:1,unitPriceCents:Math.round((subtotal??0)*100)}]});
    if(!promo.ok){if("reason" in promo&&promo.reason==="below_minimum"){discount=0;discountSnapshot=null;}else{errors.money=promo.error;return {error:promo.error,errors,values};}}
    else{discount=promo.discountCents/100;discountSnapshot=promo.snapshot;}
  }else if(excludeJobId){
    // Preserve the historical snapshot only while its price is unchanged.
    if(existingPrice?.discount_snapshot&&(Number(existingPrice.subtotal)!==subtotal||Number(existingPrice.discount_amount)!==discount))discountSnapshot=null;
  }
  const estimatedDuration = Number(text(formData, "estimatedDurationMinutes") || 0);
  return {
    values,
    technicianIds,
    technicianId: technicianId || null,
    payload: {
      customer_id: customerId,
      service_location_id: locationId || null,
      service_id: serviceId || null,
      title,
      description: text(formData, "description") || null,
      internal_notes: text(formData, "internalNotes") || null,
      customer_notes: text(formData, "customerNotes") || null,
      status,
      priority,
      schedule_commitment:scheduleCommitment,
      starts_at: scheduleComparison.values.starts_at,
      ends_at: scheduleComparison.values.ends_at,
      arrival_window_start: scheduleComparison.values.arrival_window_start,
      arrival_window_end: scheduleComparison.values.arrival_window_end,
      estimated_duration_minutes: estimatedDuration > 0 ? estimatedDuration : null,
      service_address: location ? [location.street_address, location.unit, location.city, location.state, location.postal_code].filter(Boolean).join(", ") : text(formData, "serviceAddress") || null,
      subtotal: subtotal ?? 0,
      tax_amount: tax ?? 0,
      discount_amount: discount ?? 0,
      ...(discountSnapshot!==undefined?{discount_snapshot:discountSnapshot}:{}),
      payment_status: paymentStatus,
      booking_source: text(formData, "source") || "dashboard",
      is_return_visit:isReturnVisit,
      return_visit_for_job_id:returnVisitForJobId||null,
      return_visit_reason:isReturnVisit?(text(formData,"returnVisitReason")||null):null,
    },
  };
}

export async function createJob(slug: string, _state: JobActionState, formData: FormData): Promise<JobActionState> {
  const context = await requireWorkspaceCapability(slug,"job_management");
  const { supabase, user, business, role } = context;
  const values = valuesFrom(formData);
  if (!canManageCustomers(role)) return { error: "You do not have permission to create jobs.", values };
  const requestKey = text(formData, "requestKey");
  if (!/^[0-9a-f-]{36}$/i.test(requestKey)) return { error: "Refresh the page before submitting.", values };
  const prepared = await prepareJob(formData, context, undefined, true);
  if (!("payload" in prepared)) return { error: prepared.error, warning: prepared.warning, fieldErrors: prepared.errors, values: prepared.values, technicianIds: prepared.technicianIds };
  const payload = prepared.payload!;
  let result;try{result=await createServiceJob({supabase,businessId:business.id,actorUserId:user.id,requestKey,payload,technicianIds:prepared.technicianIds??[],primaryTechnicianId:prepared.technicianId??null});}catch(error){console.error("Office job creation failed",{businessId:business.id});return{error:error instanceof Error?error.message:"The job could not be created.",values};}
  const job={id:result.jobId},assignmentError=result.assignmentError;
  revalidatePath(`/app/${slug}`); revalidatePath(`/app/${slug}/jobs`);
  if (assignmentError) redirect(`/app/${slug}/jobs/${job.id}?error=${encodeURIComponent(`Job created, but ${jobAssignmentErrorMessage(assignmentError)}`)}`);
  redirect(`/app/${slug}/jobs/${job.id}?success=Job+created`);
}

export async function updateJob(slug: string, jobId: string, _state: JobActionState, formData: FormData): Promise<JobActionState> {
  const context = await requireWorkspaceCapability(slug,"job_management");
  const { supabase, user, business, role } = context;
  const values = valuesFrom(formData);
  if (!canManageCustomers(role)) return { error: "You do not have permission to edit jobs.", values };
  const financialAccess=await resolveWorkspaceFinancialAccess(context);
  const jobDb=getSupabaseAdmin();
  if(!jobDb)return {error:"Job editing is temporarily unavailable.",values};
  const { data: owned } = await jobDb.from("jobs").select("id,status,starts_at,ends_at,arrival_window_start,arrival_window_end,schedule_commitment,assigned_technician_id,subtotal,tax_amount,discount_amount,discount_snapshot,payment_status").eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle();
  if (!owned) return { error: "Job not found.", values };
  let mixedBooking: boolean;
  try { mixedBooking = await isMixedBookingJob(supabase,business.id,jobId); }
  catch { return {error:"The rental booking could not be verified. Refresh and try again.",values}; }
  if(mixedBooking)return {error:mixedBookingChangeMessage,values};
  const { data: linkedBookingForPricing, error: linkedBookingLookupError } = await jobDb.from("bookings").select("id,total_cents,discount_cents,amount_paid_cents,balance_due_cents,balance_charge_scheduled_for,booking_items(id,inventory_item_id)").eq("business_id", business.id).eq("job_id", jobId).maybeSingle();
  if (linkedBookingLookupError) {
    console.error("Linked booking lookup failed", { code: linkedBookingLookupError.code, businessId: business.id, jobId });
    return { error: "The booking could not be verified. No job or financial changes were applied.", values };
  }
  const prepareFormData = linkedBookingForPricing || !financialAccess ? restoreStoredPaymentStatus(formData, owned.payment_status) : formData;
  if(!financialAccess){
    prepareFormData.set("subtotal",String(owned.subtotal??0));
    prepareFormData.set("taxAmount",String(owned.tax_amount??0));
    prepareFormData.set("discountAmount",String(owned.discount_amount??0));
    prepareFormData.delete("promoCode");
    prepareFormData.set("pricingMode","keep_original");
    if(text(formData,"pricingMode") && text(formData,"pricingMode")!=="keep_original")
      return {error:"Financial changes require an authorized amendment.",values};
  }
  const {data: assignmentRows, error: assignmentLookupError} = await supabase.from("job_assignments")
    .select("technician_id,assignment_role,assigned_at").eq("business_id",business.id).eq("job_id",jobId).eq("is_active",true);
  if(assignmentLookupError)return {error:"The current job assignments could not be verified.",values};
  const storedTechnicians = assignmentRows?.length
    ? [...assignmentRows].sort((a,b)=>a.assignment_role==="primary"?-1:b.assignment_role==="primary"?1:String(a.assigned_at).localeCompare(String(b.assigned_at))).map(row=>String(row.technician_id))
    : owned.assigned_technician_id ? [owned.assigned_technician_id] : [];
  const prepared = await prepareJob(prepareFormData, context, jobId, false, {job:owned,technicianIds:storedTechnicians});
  if (!("payload" in prepared)) return { error: prepared.error, fieldErrors: prepared.errors, values: financialAccess?prepared.values:values, technicianIds: prepared.technicianIds };
  let payload = { ...prepared.payload! };
  const pricingMode = text(formData, "pricingMode") || "keep_original";
  const customPricingReason = text(formData, "customPricingReason");
  const pricingModeError = validateLinkedBookingPricingMode({ hasLinkedBooking: Boolean(linkedBookingForPricing), pricingMode, role, reason: customPricingReason });
  if (pricingModeError) return { error: pricingModeError, values };
  if (linkedBookingForPricing || !financialAccess) payload = preserveLinkedBookingFinancialSnapshot(payload, owned);
  const statusChanged = payload.status !== owned.status;
  if(statusChanged&&payload.status==="completed"){
    try{
      const error=await validateEditCompletion(supabase,business.id,jobId,owned.status,formData);
      if(error)return {error,values};
    }catch(error){
      return {error:error instanceof Error?error.message:"Equipment verification could not be loaded.",values};
    }
  }
  // A replacement changes the agreed booking and must use a revision-bound amendment.
  const bookingItemId=text(formData,"bookingItemId"),replacementInventoryItemId=text(formData,"rentalInventoryItemId");
  const currentBookingItem=linkedBookingForPricing?.booking_items?.find((item:{id:string;inventory_item_id:string})=>item.id===bookingItemId);
  if(bookingItemId&&replacementInventoryItemId&&(!currentBookingItem||currentBookingItem.inventory_item_id!==replacementInventoryItemId)){
    return {error:"Rental replacements require a booking amendment with an updated financial revision.",fieldErrors:{rentalInventoryItemId:"Use the booking amendment workflow."},values};
  }
  const editablePayload = statusChanged ? { ...payload, status: owned.status } : payload;
  // Linked rental bookings retain their agreed financial snapshot during a job
  // reschedule. The database trigger owns availability, reservation movement,
  // and the immutable scheduling audit in the same transaction as this update.
  const {subtotal:_subtotal,tax_amount:_tax,discount_amount:_discount,discount_snapshot:_snapshot,payment_status:_payment,...operationalPayload}=editablePayload;
  const { error } = await supabase.from("jobs").update({ ...(financialAccess?editablePayload:operationalPayload), updated_by: user.id }).eq("id", jobId).eq("business_id", business.id);
  if (error) {
    console.error("Office job update failed", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
      businessId: business.id,
      jobId,
    });
    const databaseMessage = [error.message, error.details].filter(Boolean).join(" ");
    const userMessage = /arrival_window_order|arrival window/i.test(databaseMessage)
      ? "The arrival window must end at or after it starts."
      : /jobs_status_check|invalid.*status/i.test(databaseMessage)
        ? "Choose a valid job status."
        : /jobs_payment_status_check|invalid.*payment/i.test(databaseMessage)
          ? "Choose a valid payment status."
          : /completed.*invoice|invoice.*completed|billing/i.test(databaseMessage)
            ? "The job could not be completed because its billing record is not ready."
            : "The job could not be saved. Please review the fields and try again.";
    return { error: userMessage, values };
  }
  const booking = linkedBookingForPricing;
  if(booking){
    if(payload.starts_at !== owned.starts_at || payload.ends_at !== owned.ends_at){
      const timeParts=(value:string|null)=>value?new Intl.DateTimeFormat("en-GB",{timeZone:business.timezone??"America/Phoenix",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value)):null;
      const {error:bookingScheduleError}=await supabase.from("bookings").update({event_start_time:timeParts(payload.starts_at),event_end_time:timeParts(payload.ends_at)}).eq("id",booking.id).eq("business_id",business.id);
      if(bookingScheduleError)return{error:"The job was saved, but its booking schedule could not be updated.",values};
    }
  }
  const selectedTechnicians = prepared.technicianIds ?? [];
  const assignmentChanged = storedTechnicians.length !== selectedTechnicians.length ||
    storedTechnicians[0] !== selectedTechnicians[0] ||
    storedTechnicians.some(id=>!selectedTechnicians.includes(id));
  const { error: assignmentError } = assignmentChanged ? await supabase.rpc("set_job_technicians_with_rental_sync_v1", {
    p_job_id: jobId,
    p_technician_ids: selectedTechnicians,
    p_request_id: randomUUID(),
  }) : {error:null};
  if (assignmentError) {
    console.error("Job team update failed", {code:assignmentError.code,message:assignmentError.message,businessId:business.id,jobId});
    revalidatePath(`/app/${slug}/jobs`); revalidatePath(`/app/${slug}/jobs/${jobId}`);
    return { error: `Job details saved. ${jobAssignmentErrorMessage(assignmentError)}`, values, technicianIds:prepared.technicianIds };
  }
  if (statusChanged&&payload.status!=="completed") {
    try {
      await changeJobStatusWorkflow({ supabase, businessId: business.id, actorUserId: user.id, actorRole:context.role, jobId, status: String(payload.status), expectedCurrentStatus: String(owned.status) });
    } catch (error) {
      const message = error instanceof JobStatusWorkflowError ? error.message : "The job status could not be updated.";
      console.error("Job status workflow failed during edit", { code: error instanceof JobStatusWorkflowError ? error.code : undefined, message, businessId: business.id, jobId });
      return { error: message, values, technicianIds: prepared.technicianIds };
    }
  }
  await Promise.allSettled([
    prepared.technicianId && prepared.technicianId !== owned.assigned_technician_id
      ? JobNotificationService.technicianAssigned(jobId) : Promise.resolve(),
    payload.starts_at !== owned.starts_at || payload.ends_at !== owned.ends_at
      ? JobNotificationService.jobRescheduled(jobId) : Promise.resolve(),
    payload.status === "confirmed" && owned.status !== "confirmed"
      ? JobNotificationService.jobConfirmed(jobId) : Promise.resolve(),
  ]);
  revalidatePath(`/app/${slug}/jobs`); revalidatePath(`/app/${slug}/jobs/${jobId}`);
  // The canonical action records the verified return before completing and billing.
  if(statusChanged&&payload.status==="completed")await changeJobStatus(slug,jobId,formData);
  redirect(`/app/${slug}/jobs/${jobId}?success=Job+updated`);
}

export async function assignJobTechnician(slug: string, jobId: string, formData: FormData) {
  const { supabase, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) {
    redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Your workspace role does not allow job assignment. Ask an owner or admin to grant manager access.")}`);
  }
  const technicianIds = technicianIdsFrom(formData);
  const technicianId = technicianIds[0] ?? null;
  const { data: job, error: jobError } = await supabase.from("jobs")
    .select("id,starts_at,ends_at,arrival_window_start,arrival_window_end,assigned_technician_id,schedule_commitment")
    .eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle();
  if (jobError || !job) {
    console.error("Job assignment lookup failed", { code: jobError?.code, businessId: business.id, jobId });
    redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("The job could not be loaded for assignment.")}`);
  }
  if (technicianIds.length) {
    const { data: selectedTechnicians } = await supabase.from("assignable_technician_directory_v1").select("id,technician_status").eq("business_id", business.id).eq("is_active", true).eq("is_technician", true).eq("can_be_assigned_jobs", true).in("id", technicianIds);
    if ((selectedTechnicians?.length ?? 0) !== technicianIds.length) {
      redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Choose an active technician who can be assigned jobs.")}`);
    }
    if (selectedTechnicians?.some(technician => technician.technician_status === "off_duty")) {
      redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("That technician is currently off duty.")}`);
    }
  }
  const conflicts = await Promise.all(technicianIds.map(id => validateTechnicianAssignmentConflict({
    supabase, businessId: business.id,
    startsAt: job.starts_at ? new Date(job.starts_at) : null,
    endsAt: job.ends_at ? new Date(job.ends_at) : null,
    arrivalWindowStart: job.arrival_window_start ? new Date(job.arrival_window_start) : null,
    arrivalWindowEnd: job.arrival_window_end ? new Date(job.arrival_window_end) : null,
    technicianId: id, excludeJobId: jobId,
  })));
  const conflict = conflicts.find(Boolean);
  if (conflict) {
    redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(conflict)}`);
  }
  const { error } = await supabase.rpc("set_job_technicians_with_rental_sync_v1", {
    p_job_id: jobId,
    p_technician_ids: technicianIds,
    p_request_id: randomUUID(),
  });
  if (error) {
    console.error("Job technician assignment failed", { code: error.code, message:error.message, businessId: business.id, jobId });
    redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(jobAssignmentErrorMessage(error))}`);
  }
  if (technicianId && technicianId !== job.assigned_technician_id) {
    await JobNotificationService.technicianAssigned(jobId);
  }
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  revalidatePath(`/app/${slug}/jobs`);
  revalidatePath(`/app/${slug}/schedule`);
  revalidatePath(`/app/${slug}/dispatch`);
  redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent(technicianIds.length ? `${technicianIds.length} technician${technicianIds.length === 1 ? "" : "s"} assigned.` : "Job moved to unassigned.")}`);
}

/** Records a staff-selected acquisition channel for any job, not only pending rentals. */
export async function updateJobMarketingSource(slug:string,jobId:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"job_management");
 if(!canManageCustomers(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 const source=jobMarketingSource(text(formData,"marketingSource"));
 if(!source)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Choose a valid marketing source.")}`);
 const {data:job,error:jobLookupError}=await supabase.from("jobs").select("id").eq("id",jobId).eq("business_id",business.id).eq("is_deleted",false).maybeSingle();
 if(jobLookupError||!job)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Job not found.")}`);
 const {data:booking,error:bookingLookupError}=await supabase.from("bookings").select("id").eq("business_id",business.id).eq("job_id",jobId).maybeSingle();
 if(bookingLookupError)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Booking attribution could not be checked. Please retry.")}`);
 // A linked booking is what powers acquisition reporting. Dashboard/manual work is
 // intentionally left without an invented attribution snapshot.
 if(booking&&source!=="dashboard"){
  try{await applyAssistedBookingAttribution(supabase,{businessId:business.id,bookingId:booking.id,attribution:{kind:"manual",source:source==="unknown"?"unknown":source}});}
  catch{redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Marketing attribution could not be saved. Please retry.")}`);}
 }
 const {error}=await supabase.from("jobs").update({booking_source:source,updated_by:user.id}).eq("id",jobId).eq("business_id",business.id).eq("is_deleted",false);
 if(error)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Marketing source could not be saved.")}`);
 revalidatePath(`/app/${slug}/jobs`);revalidatePath(`/app/${slug}/jobs/${jobId}`);revalidatePath(`/app/${slug}/marketing/funnel`);
 redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent("Marketing source saved.")}`);
}

/** Saves per-job exceptions for rental lifecycle SMS without changing customer consent. */
export async function updateRentalJobSmsPreferences(slug:string,jobId:string,formData:FormData){
 const {supabase,user,business,role}=await requireWorkspaceCapability(slug,"job_management");
 if(!canManageCustomers(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 const {data:job,error:lookupError}=await supabase.from("jobs").select("id").eq("id",jobId).eq("business_id",business.id).eq("is_deleted",false).maybeSingle();
 if(lookupError||!job)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Job not found.")}`);
 const {error}=await supabase.from("jobs").update({
  suppress_rental_reminder_sms:formData.get("suppressRentalReminderSms")==="on",
  suppress_technician_en_route_sms:formData.get("suppressTechnicianEnRouteSms")==="on",
  updated_by:user.id,
 }).eq("id",jobId).eq("business_id",business.id).eq("is_deleted",false);
 if(error)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Rental SMS settings could not be saved.")}`);
 revalidatePath(`/app/${slug}/jobs/${jobId}`);
 redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent("Rental SMS settings saved.")}`);
}

export async function changeJobStatus(slug: string, jobId: string, formData: FormData) {
  const { supabase, user, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const status = text(formData, "status");
  if(status==="canceled"&&await isMixedBookingJob(supabase,business.id,jobId))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(mixedBookingChangeMessage)}`);
  if(status==="completed"&&text(formData,"returnOutcome")==="exception"){
    const {data:job}=await supabase.from("jobs").select("status").eq("business_id",business.id).eq("id",jobId).eq("is_deleted",false).maybeSingle();
    if(!job||!workflowTransitions(job.status,await workflowEnforced(supabase,business.id)).includes("completed"))redirect(`/app/${slug}/jobs/${jobId}?error=Invalid+status`);
    try{await recordJobReturnReport(supabase,business.id,jobId,formData);}
    catch(error){redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(error instanceof Error?error.message:"Report failed.")}`);}
    revalidatePath(`/app/${slug}/jobs/${jobId}`);
    redirect(`/app/${slug}/jobs/${jobId}?success=Equipment+report+saved`);
  }
  let result;
  try {
    if(status==="completed"){
      const {data:job}=await supabase.from("jobs").select("status").eq("business_id",business.id).eq("id",jobId).eq("is_deleted",false).maybeSingle();
      if(!job||!workflowTransitions(job.status,await workflowEnforced(supabase,business.id)).includes("completed"))throw new Error("This job cannot be completed from its current status.");
      const equipment=await jobReturnContext(supabase,business.id,jobId);
      if(equipment?.manifest.length&&!equipment.returned)await confirmJobReturn(supabase,business.id,jobId,text(formData,"returnFingerprint"),text(formData,"requestId"),text(formData,"resolutionNote"));
    }
    result = await changeJobStatusWorkflow({ supabase, businessId: business.id, actorUserId: user.id, jobId, status, actorRole:role,
      collectPayment:formData.get("deferPayment")==="on"?false:undefined });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Status could not be updated.";
    redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  if (result!.billingRequiresAttention) redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(`${result!.completionMessage} Please contact support before closing this order.`)}`);
  redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent(result!.completionMessage)}`);
}

export async function assignRentalOperation(slug: string, jobId: string, operationId: string, formData: FormData) {
  const { supabase, role } = await requireWorkspaceCapability(slug, "job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const technicianId = text(formData, "technicianId");
  if (!technicianId) redirect(`/app/${slug}/jobs/${jobId}?error=Choose+a+technician`);
  const assignmentRole = formData.get("assignmentRole") === "secondary" ? "secondary" : "primary";
  const { error } = await supabase.rpc("set_rental_operation_assignment_v1", { p_operation_id: operationId, p_technician_id: technicianId, p_assignment_role: assignmentRole, p_request_id: randomUUID() });
  if (error) redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Rental operation assignment could not be saved.")}`);
  revalidatePath(`/app/${slug}/jobs/${jobId}`); revalidatePath("/tech");
  redirect(`/app/${slug}/jobs/${jobId}?success=Rental+operation+assignment+saved`);
}

export async function removeRentalOperationAssignment(slug: string, jobId: string, assignmentId: string) {
  const { supabase, role } = await requireWorkspaceCapability(slug, "job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const { error } = await supabase.rpc("remove_rental_operation_assignment_v1", { p_assignment_id: assignmentId, p_request_id: randomUUID() });
  if (error) redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Rental operation assignment could not be removed.")}`);
  revalidatePath(`/app/${slug}/jobs/${jobId}`); revalidatePath("/tech");
  redirect(`/app/${slug}/jobs/${jobId}?success=Rental+operation+assignment+removed`);
}

export async function setRentalOperationSchedule(slug: string, jobId: string, operationId: string, formData: FormData) {
  const { supabase, business, role } = await requireWorkspaceCapability(slug, "job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const date = text(formData, "operationDate"), start = text(formData, "operationStart"), end = text(formData, "operationEnd");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) redirect(`/app/${slug}/jobs/${jobId}?error=Enter+a+valid+operation+window`);
  const startsAt = zonedDateTimeToUtc(date, start, business.timezone), endsAt = zonedDateTimeToUtc(date, end, business.timezone);
  if (endsAt <= startsAt) redirect(`/app/${slug}/jobs/${jobId}?error=The+operation+end+must+be+after+the+start`);
  const { error } = await supabase.rpc("set_rental_operation_schedule_v1", { p_operation_id: operationId, p_starts_at: startsAt.toISOString(), p_ends_at: endsAt.toISOString(), p_request_id: randomUUID() });
  if (error) redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Rental operation schedule could not be saved.")}`);
  revalidatePath(`/app/${slug}/jobs/${jobId}`); revalidatePath("/tech");
  redirect(`/app/${slug}/jobs/${jobId}?success=Rental+operation+schedule+saved`);
}

export async function saveRentalManifestProgress(slug: string, jobId: string, formData: FormData) {
  const {user, business, role} = await requireWorkspaceCapability(slug, "job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const saved=await saveAuthorizedRentalManifestProgress({businessId:business.id,jobId,userId:user.id},formData);
  if (!saved) redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("The manifest update could not be saved. Refresh and try again.")}`);
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  const phase = formData.get("phase");
  redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent(phase === "loading" ? "Loading checklist saved." : "Pickup checklist saved.")}`);
}

export async function saveJobAddon(slug:string,jobId:string,formData:FormData){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"job_management");
 if(!canManageCustomers(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 if(await isMixedBookingJob(supabase,business.id,jobId))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(mixedBookingChangeMessage)}`);
 const addonId=text(formData,"addonId")||null,catalogId=text(formData,"catalogId")||null,name=text(formData,"name"),description=text(formData,"description"),quantity=Number(text(formData,"quantity")||"1"),unitPrice=parseJobAddonPriceCents(formData.get("unitPrice")),isTaxable=formData.get("isTaxable")==="on";
 if(!name||!Number.isInteger(quantity)||quantity<1||quantity>10000||unitPrice===null)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Enter a name, a whole quantity, and a valid non-negative price.")}`);
 const {error}=await supabase.rpc("save_job_addon",{p_business_id:business.id,p_job_id:jobId,p_addon_id:addonId,p_catalog_id:catalogId,p_name:name,p_description:description,p_quantity:quantity,p_unit_price_cents:unitPrice,p_is_taxable:isTaxable});
 if(error){console.error("Job add-on save failed",{code:error.code,message:error.message,businessId:business.id,jobId});redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(error.code==="42501"?"You do not have permission to update add-ons.":"The add-on could not be saved.")}`);}
 revalidatePath(`/app/${slug}/jobs/${jobId}`);revalidatePath(`/manage-booking`);redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent("Add-on saved. No payment was charged.")}`);
}

export async function removeJobAddon(slug:string,jobId:string,formData:FormData){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"job_management");
 if(!canManageCustomers(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 if(await isMixedBookingJob(supabase,business.id,jobId))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(mixedBookingChangeMessage)}`);
 const addonId=text(formData,"addonId");if(!addonId)redirect(`/app/${slug}/jobs/${jobId}?error=Add-on+not+found`);
 const {error}=await supabase.rpc("remove_job_addon",{p_business_id:business.id,p_job_id:jobId,p_addon_id:addonId});
 if(error){console.error("Job add-on removal failed",{code:error.code,message:error.message,businessId:business.id,jobId,addonId});redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("The add-on could not be removed.")}`);}
 revalidatePath(`/app/${slug}/jobs/${jobId}`);revalidatePath(`/manage-booking`);redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent("Add-on removed. No payment was refunded or charged.")}`);
}

export async function saveJobAddonCatalog(slug:string,jobId:string,formData:FormData){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"job_management");
 if(!canManageCustomers(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 const name=text(formData,"name"),description=text(formData,"description"),price=parseJobAddonPriceCents(formData.get("unitPrice")),taxable=formData.get("isTaxable")==="on",taxCode=text(formData,"taxCode")||null;
 if(!name||price===null)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Enter a name and a valid default price.")}`);
 if(!validStripeTaxCode(taxCode))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Choose a classification from the Stripe Tax picker or clear the override.")}`);
 const {data:taxSettings}=await supabase.from("business_billing_settings").select("tax_enabled,tax_calculation_method,default_addon_stripe_tax_code").eq("business_id",business.id).maybeSingle();
 if(taxable&&taxSettings?.tax_enabled&&taxSettings?.tax_calculation_method==="automatic"&&!taxCode&&!taxSettings.default_addon_stripe_tax_code)redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Set an add-on Stripe Tax classification before saving this taxable catalog item.")}`);
 const {error}=await supabase.from("job_addon_catalog").insert({business_id:business.id,name,description:description||null,default_unit_price_cents:price,is_taxable:taxable,tax_code:taxCode,visibility:"admin_only",is_active:true});
 if(error){console.error("Add-on catalog save failed",{code:error.code,businessId:business.id});redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(error.code==="23505"?"An add-on with that name already exists.":"The saved add-on could not be created.")}`);}
 revalidatePath(`/app/${slug}/jobs`);revalidatePath(`/app/${slug}/jobs/${jobId}`);redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent("Saved admin-only add-on created.")}`);
}

export async function overrideBookingDeliveryFee(slug:string,jobId:string,formData:FormData){
 const {business,role}=await requireWorkspaceCapability(slug,"job_management");
 if(!canManageCustomers(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 void formData;
 // This legacy path has no tax-aware preview or versioned acceptance snapshot.
 // Keep delivery changes available through a future amendment flow only.
 redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Delivery changes need a tax-aware booking amendment review. No financial records were changed.")}`);
}


export async function chargeCompletedJobCardOnFile(slug:string,jobId:string){
 const {supabase,business,role}=await requireFinancialWorkspaceCapability(slug,"invoices");
 if(!canManageFinancials(role))redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 const {data:job}=await supabase.from("jobs").select("id,status").eq("id",jobId).eq("business_id",business.id).eq("is_deleted",false).maybeSingle();
 if(!job||job.status!=="completed")redirect(`/app/${slug}/jobs/${jobId}?error=Only+completed+jobs+can+be+charged`);
 if(!await prepareCompletedPaymentRetry(business.id,jobId))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Payment needs reconciliation before retrying.")}`);
 const result=await processCompletedJobBilling(jobId,{force:true,forceAutoCharge:true});
 if(!result.ok||result.action!=="paid")redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(result.error??"The card could not be charged. Confirm that the customer has an active card on file.")}`);
 revalidatePath(`/app/${slug}/jobs/${jobId}`);revalidatePath(`/app/${slug}/financials/scheduled-payments`);
 redirect(`/app/${slug}/jobs/${jobId}?success=Card+on+file+charged+successfully`);
}

export async function resendJobReceipt(slug: string, jobId: string) {
 const { supabase, business, role } = await requireWorkspaceCapability(slug, "job_management");
 if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 const [{ data: job }, { data: booking }, { data: payments }] = await Promise.all([
  supabase.from("jobs").select("id,customers!jobs_customer_tenant_fk(preferred_contact_method,sms_consent_status)").eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle(),
  supabase.from("bookings").select("id").eq("business_id", business.id).eq("job_id", jobId).maybeSingle(),
  supabase.from("payments").select("id,invoice_id").eq("business_id", business.id).eq("job_id", jobId).eq("status", "succeeded").order("paid_at", { ascending: false }).limit(1),
 ]);
 if (!job) redirect(`/app/${slug}/jobs/${jobId}?error=Job+not+found`);
 const customer = Array.isArray(job.customers) ? job.customers[0] : job.customers;
 const channel = customer?.sms_consent_status === "express" ? "sms" : customer?.preferred_contact_method;
 if (channel !== "email" && channel !== "sms") redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent("Set the customer’s contact preference to email or text before resending a receipt.")}`);
 const payment = payments?.[0];
 let result: { ok: boolean; skipped?: boolean; error?: string };
 if (channel === "sms") result = await sendRentalLifecycleSms({ jobId, bookingId: booking?.id, type: "payment_receipt", forceResend: true });
 else if (payment?.invoice_id) result = await sendInvoiceFinancialEmail(payment.invoice_id, "receipt_sent", { paymentId: payment.id, forceResend: true });
 else if (booking) result = await sendBookingPaymentReceiptEmail(booking.id, jobId, { forceResend: true });
 else result = { ok: false, error: "No payment receipt is available for this job." };
 if (!result.ok || result.skipped) redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(result.error || "The receipt could not be sent. Verify the customer’s selected contact details and text consent.")}`);
 revalidatePath(`/app/${slug}/jobs/${jobId}`);
 redirect(`/app/${slug}/jobs/${jobId}?success=${encodeURIComponent(`Receipt resent by ${channel === "sms" ? "text message" : "email"}.`)}`);
}

export async function cancelJob(slug: string, jobId: string, formData: FormData) {
  const { supabase, user, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
 if(await isMixedBookingJob(supabase,business.id,jobId))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(mixedBookingChangeMessage)}`);
  const { data: currentJob } = await supabase.from("jobs").select("status").eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle();
  if (!currentJob || !canTransitionJob(currentJob.status as JobStatus, "canceled")) {
    redirect(`/app/${slug}/jobs/${jobId}?error=This+job+can+no+longer+be+cancelled`);
  }
  const { error } = await supabase.from("jobs").update({
    status: "canceled", canceled_at: new Date().toISOString(),
    cancellation_reason: text(formData, "cancellationReason") || "Cancelled by office",
    updated_by: user.id,
  }).eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false);
  if (error) redirect(`/app/${slug}/jobs/${jobId}?error=Job+could+not+be+cancelled`);
  await JobNotificationService.jobCancelled(jobId);
  revalidatePath(`/app/${slug}/jobs`); redirect(`/app/${slug}/jobs/${jobId}?success=Job+cancelled`);
}

export async function addJobNote(slug: string, jobId: string, formData: FormData) {
  const { supabase, user, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const note = text(formData, "note");
  if (!note || note.length > 4000) redirect(`/app/${slug}/jobs/${jobId}?error=Enter+a+note+under+4,000+characters`);
  const noteType = text(formData, "noteType");
  if (!["internal", "customer_visible"].includes(noteType)) redirect(`/app/${slug}/jobs/${jobId}?error=Choose+a+valid+note+type`);
  const { data: job } = await supabase.from("jobs").select("id").eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle();
  if (!job) redirect(`/app/${slug}/jobs/${jobId}?error=Job+not+found`);
  const { data: employee } = await supabase.from("employees").select("id,preferred_name").eq("business_id",business.id).eq("auth_user_id",user.id).maybeSingle();
  const { error } = await supabase.from("job_notes").insert({
    business_id: business.id, job_id: jobId, body: note, note_type: noteType,
    author_id: user.id, author_employee_id:employee?.id??null,
    author_name: employee?.preferred_name?.trim() || "Office team",
  });
  if (error) {
    console.error("Job note insert failed", { code: error.code, businessId: business.id, jobId });
    redirect(`/app/${slug}/jobs/${jobId}?error=Note+could+not+be+added`);
  }
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  redirect(`/app/${slug}/jobs/${jobId}?success=Note+added`);
}

export async function editJobNote(slug: string, jobId: string, formData: FormData) {
  const { supabase, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const noteId = text(formData, "noteId");
  const body = text(formData, "body") || text(formData, "note");
  const noteType = text(formData, "noteType");
  if (!body || body.length > 4000 || !["internal", "customer_visible", "technician"].includes(noteType)) redirect(`/app/${slug}/jobs/${jobId}?error=Enter+a+valid+note+under+4,000+characters`);
  const { error } = await supabase.from("job_notes").update({ body, note_type: noteType }).eq("id", noteId).eq("job_id", jobId).eq("business_id", business.id);
  if (error) {
    console.error("Job note edit failed", { code: error.code, businessId: business.id, jobId, noteId });
    redirect(`/app/${slug}/jobs/${jobId}?error=Note+could+not+be+updated`);
  }
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  redirect(`/app/${slug}/jobs/${jobId}?success=Note+updated`);
}

export async function addJobPhoto(slug: string, jobId: string, formData: FormData) {
  const { supabase, user, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const { data: job } = await supabase.from("jobs").select("id").eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle();
  if (!job) redirect(`/app/${slug}/jobs/${jobId}?error=Job+not+found`);
  const file = formData.get("photo");
  if (!(file instanceof File) || !file.size) redirect(`/app/${slug}/jobs/${jobId}?error=Choose+a+photo`);
  if (file.size > 10 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp", "image/heic"].includes(file.type)) {
    redirect(`/app/${slug}/jobs/${jobId}?error=Use+a+JPG,+PNG,+WebP,+or+HEIC+under+10MB`);
  }
  const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${business.id}/${jobId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from("job-photos").upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) {
    console.error("Job photo upload failed", { code: uploadError.name, businessId: business.id, jobId });
    redirect(`/app/${slug}/jobs/${jobId}?error=Photo+could+not+be+uploaded`);
  }
  const { error } = await supabase.from("job_photos").insert({
    business_id: business.id, job_id: jobId, storage_path: path,
    caption: text(formData, "caption") || null,
    photo_type: ["before", "after", "general"].includes(text(formData, "photoType")) ? text(formData, "photoType") : "general",
    uploaded_by: user.id,
  });
  if (error) {
    await supabase.storage.from("job-photos").remove([path]);
    console.error("Job photo metadata insert failed", { code: error.code, businessId: business.id, jobId });
    redirect(`/app/${slug}/jobs/${jobId}?error=Photo+could+not+be+saved`);
  }
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  redirect(`/app/${slug}/jobs/${jobId}?success=Photo+added`);
}

export async function removeJobPhoto(slug: string, jobId: string, formData: FormData) {
  const { supabase, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs/${jobId}?error=Permission+denied`);
  const photoId = text(formData, "photoId");
  const { data: photo } = await supabase.from("job_photos").select("id,storage_path").eq("id", photoId).eq("job_id", jobId).eq("business_id", business.id).maybeSingle();
  if (!photo) redirect(`/app/${slug}/jobs/${jobId}?error=Photo+not+found`);
  const { error } = await supabase.from("job_photos").delete().eq("id", photo.id).eq("business_id", business.id);
  if (error) {
    console.error("Job photo removal failed", { code: error.code, businessId: business.id, jobId, photoId });
    redirect(`/app/${slug}/jobs/${jobId}?error=Photo+could+not+be+removed`);
  }
  const { error: storageError } = await supabase.storage.from("job-photos").remove([photo.storage_path]);
  if (storageError) console.warn("Removed job photo object cleanup failed", { code: storageError.name, businessId: business.id, jobId, photoId });
  revalidatePath(`/app/${slug}/jobs/${jobId}`);
  redirect(`/app/${slug}/jobs/${jobId}?success=Photo+removed`);
}

export async function archiveJob(slug: string, jobId: string) {
  const { supabase, user, business, role } = await requireWorkspaceCapability(slug,"job_management");
  if (!canManageCustomers(role)) redirect(`/app/${slug}/jobs?error=Permission+denied`);
 if(await isMixedBookingJob(supabase,business.id,jobId))redirect(`/app/${slug}/jobs/${jobId}?error=${encodeURIComponent(mixedBookingChangeMessage)}`);
  await supabase.from("jobs").update({ is_deleted: true, updated_by: user.id }).eq("id", jobId).eq("business_id", business.id);
  revalidatePath(`/app/${slug}/jobs`); redirect(`/app/${slug}/jobs?success=Job+archived`);
}
