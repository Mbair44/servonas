import type { SupabaseClient } from "@supabase/supabase-js";

export const paymentReconciliationMessage = "A previous payment needs review by the rental business before another payment can be made. Please contact the rental business and ask them to resolve the previous payment in the job’s Customer booking section.";

/** Fail closed if the payment-operation ledger cannot be checked. */
export async function bookingPaymentNeedsReview(db: SupabaseClient, businessId: string, jobId: string | null): Promise<boolean> {
  if (!jobId) return false;
  const { data, error } = await db.from("completed_job_payment_operations")
    .select("id").eq("business_id", businessId).eq("job_id", jobId)
    .in("status", ["quarantined", "ready", "provider_pending", "processing", "requires_action"])
    .limit(1);
  return Boolean(error || data?.length);
}
