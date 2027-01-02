import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "../supabaseAdmin.ts";
import { isMixedBookingSnapshot } from "../rentalBookingPresentation.ts";

/**
 * Verify access with the caller's tenant-scoped client before reading the
 * restricted bundle snapshot on the server. Only the classification is returned.
 */
export async function isAuthorizedMixedBookingJob(db: SupabaseClient, businessId: string, jobId: string, getAdmin: () => ReturnType<typeof getSupabaseAdmin> = getSupabaseAdmin) {
  const { data: booking, error } = await db.from("bookings").select("id")
    .eq("business_id", businessId).eq("job_id", jobId).maybeSingle();
  if (error) {
    console.error("Job booking lookup failed", { businessId, jobId, code: error.code });
    throw new Error("Rental booking type could not be verified.");
  }
  if (!booking) return false;

  const admin = getAdmin();
  if (!admin) throw new Error("Rental booking type could not be verified.");
  const { data: bundle, error: bundleError } = await admin.from("booking_bundle_selections")
    .select("bundle_snapshot").eq("business_id", businessId).eq("booking_id", booking.id).maybeSingle();
  if (bundleError) {
    console.error("Job booking classification failed", { businessId, jobId, code: bundleError.code });
    throw new Error("Rental booking type could not be verified.");
  }
  return isMixedBookingSnapshot(bundle);
}
