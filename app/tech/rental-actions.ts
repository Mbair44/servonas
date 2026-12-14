"use server";

import { randomUUID } from "node:crypto";
import { recordTechnicianPayment } from "./actions";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { processCompletedJobBilling } from "@/lib/financial/recurringBilling";
import { sendRentalLifecycleSms } from "@/lib/communications/rentalLifecycleSms";
import { saveAuthorizedRentalManifestProgress } from "@/lib/rentalEquipmentManifestServer";

const allowed = new Set(["scheduled","dispatched","en_route","arrived","in_progress","completed"]);

export async function saveRentalOperationManifest(operationId: string, form: FormData) {
  const { supabase, user, operation } = await authorizedOperation(operationId);
  const path = `/tech/rental-operations/${operationId}`;
  const expectedPhase = operation.operation_type === "delivery" ? "loading" : "pickup";
  if (!operation.job_id || operation.status === "completed" || operation.status === "canceled" || form.get("phase") !== expectedPhase)
    redirect(`${path}?error=Checklist+access+is+unavailable`);
  const { data: assigned, error: assignmentError } = await supabase.rpc("is_active_assigned_rental_operation", {
    p_business_id: operation.business_id, p_operation_id: operationId,
  });
  if (assignmentError || !assigned) redirect(`${path}?error=Checklist+access+is+unavailable`);
  const saved = await saveAuthorizedRentalManifestProgress({ businessId: operation.business_id, jobId: operation.job_id, userId: user.id }, form);
  if (!saved) redirect(`${path}?error=${encodeURIComponent("Checklist could not be saved. Review the quantities and try again.")}`);
  revalidatePath(path);
  redirect(`${path}?success=${encodeURIComponent(expectedPhase === "loading" ? "Loading checklist saved." : "Pickup checklist saved.")}#rental-manifest-title`);
}

async function authorizedOperation(operationId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId)) {
    redirect("/tech?error=Rental+operation+not+found");
  }
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/tech/rental-operations/${operationId}`)}`);
  const { data: operation } = await supabase.from("rental_operations")
    .select("id,business_id,booking_id,job_id,operation_type,status")
    .eq("id", operationId).maybeSingle();
  if (!operation) redirect("/tech?error=Rental+operation+not+found");
  const { data: technician } = await supabase.from("technician_profiles").select("id")
    .eq("business_id", operation.business_id).eq("member_user_id", user.id).eq("is_active", true)
    .eq("is_technician", true).eq("can_be_assigned_jobs", true).maybeSingle();
  if (!technician?.id) redirect(`/tech/rental-operations/${operationId}?error=Your+technician+profile+is+not+active+or+eligible`);
  const { data: assignment } = await supabase.from("rental_operation_assignments")
    .select("id,assignment_role").eq("business_id", operation.business_id)
    .eq("operation_id", operationId).eq("is_active", true)
    .eq("technician_id", technician.id)
    .maybeSingle();
  if (!assignment) redirect(`/tech/rental-operations/${operationId}?error=This+operation+is+no+longer+assigned+to+your+technician+account`);
  return { supabase, user, operation };
}

export async function recordRentalOperationPayment(operationId:string,form:FormData){
  const {operation,supabase,user}=await authorizedOperation(operationId);
  const path=`/tech/rental-operations/${operationId}`;
  if(operation.operation_type!=="delivery"||!operation.job_id)redirect(`${path}?error=Payment+collection+is+unavailable`);
  const {data:technician}=await supabase.from("technician_profiles").select("id").eq("business_id",operation.business_id).eq("member_user_id",user.id).maybeSingle();
  const {data:lead}=await supabase.from("rental_operation_assignments").select("id").eq("business_id",operation.business_id).eq("operation_id",operationId).eq("technician_id",technician?.id??"").eq("assignment_role","primary").eq("is_active",true).maybeSingle();
  if(!lead)redirect(`${path}?error=Only+the+assigned+delivery+lead+can+collect`);
  const {data:permitted}=await supabase.rpc("can_collect_assigned_job_payment",{p_business_id:operation.business_id,p_job_id:operation.job_id});
  if(!permitted)redirect(`${path}?error=Payment+collection+is+not+authorized`);
  await recordTechnicianPayment(operation.job_id,form,path);
}

export async function transitionRentalOperation(operationId: string, formData: FormData) {
  const { supabase, user, operation } = await authorizedOperation(operationId);
  const status = String(formData.get("status") ?? "");
  const requestId = String(formData.get("requestId") ?? randomUUID());
  if (!allowed.has(status)) redirect(`/tech/rental-operations/${operationId}?error=Invalid+status`);
  const { error } = await supabase.rpc("transition_assigned_rental_operation_v1", { p_operation_id: operationId, p_status: status, p_request_id: requestId });
  if (error) {
    console.error("Rental operation transition failed", { code: error.code, message: error.message, details: error.details, hint: error.hint, operationId, userId: user.id, status });
    redirect(`/tech/rental-operations/${operationId}?error=${encodeURIComponent(error.code === "42501" ? "This operation is no longer assigned to your account." : "The operation status could not be updated. Refresh and try again.")}`);
  }
  if (status === "en_route") await sendRentalLifecycleSms({ bookingId: operation.booking_id, type: operation.operation_type === "pickup" ? "pickup_en_route" : "technician_en_route" }).catch(() => undefined);
  if (status === "completed" && operation.operation_type === "delivery" && operation.job_id) {
    const billing = await processCompletedJobBilling(operation.job_id);
    if (!billing.ok || billing.action === "payment_failed") {
      revalidatePath(`/tech/rental-operations/${operationId}`);
      redirect(`/tech/rental-operations/${operationId}?success=Delivery+completed&error=${encodeURIComponent("Billing requires office attention")}`);
    }
  }
  revalidatePath("/tech"); revalidatePath(`/tech/rental-operations/${operationId}`);
  redirect(`/tech/rental-operations/${operationId}?success=Operation+status+updated`);
}
