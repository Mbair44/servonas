import type { SupabaseClient } from "@supabase/supabase-js";

/** Claim a delivery before calling the provider. Failed or queued sends need review. */
export async function claimBookingEmailEvent(
  db: SupabaseClient,
  existing: { id: string; status: string } | null,
  payload: Record<string, unknown>,
) {
  if (existing) {
    if (existing.status !== "stubbed") {
      return { data: null, error: { code: "DELIVERY_REVIEW_REQUIRED" } };
    }
    return db.from("job_communication_events").update(payload)
      .eq("id", existing.id).eq("status", "stubbed").is("provider_message_id", null)
      .select("id").maybeSingle();
  }
  return db.from("job_communication_events").insert(payload).select("id").single();
}
