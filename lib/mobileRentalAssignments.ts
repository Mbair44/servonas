import type { SupabaseClient } from "@supabase/supabase-js";

/** The database checks active employment, membership and tenant eligibility. */
export async function validateMobileRentalTechnicians(db: SupabaseClient, businessId: string, ids: string[]) {
  try {
    const checks = await Promise.all(ids.map(id =>
      db.rpc("is_assignable_technician_v1", { p_business_id: businessId, p_technician_id: id }),
    ));
    if (checks.some(check => check.error)) return "unavailable" as const;
    if (checks.some(check => check.data !== true)) return "ineligible" as const;
    return "valid" as const;
  } catch {
    return "unavailable" as const;
  }
}

/** Use the authenticated caller and the canonical transactional assignment RPC. */
export async function saveMobileRentalTechnicians(db: SupabaseClient, jobId: string, ids: string[], requestId: string) {
  try {
    const { error } = await db.rpc("set_job_technicians_with_rental_sync_v1", {
      p_job_id: jobId, p_technician_ids: ids, p_request_id: requestId,
    });
    return !error;
  } catch {
    // The booking already exists. Report the assignment failure without
    // encouraging a second booking submission.
    return false;
  }
}

/** A retry must never overwrite assignments edited after booking creation. */
export async function mobileRentalTechniciansMatch(db: SupabaseClient, businessId: string, jobId: string, ids: string[]) {
  try {
    const { data, error } = await db.from("job_assignments")
      .select("technician_id,assignment_role")
      .eq("business_id", businessId).eq("job_id", jobId).eq("is_active", true);
    if (error || !data || data.length !== ids.length) return false;
    return ids.every((id, index) => data.some(row =>
      row.technician_id === id && row.assignment_role === (index === 0 ? "primary" : "helper"),
    ));
  } catch {
    return false;
  }
}
