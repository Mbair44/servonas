import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { canManageCustomers } from "@/lib/access";
import { loadMobileBookingConfig } from "@/lib/mobileBookingConfig";
import { createMobileAuthorizationContext, MobileApiError, newMobileRequestId, requireMobileWorkspace } from "@/lib/mobileApi";
import { handleMobileApiError, mobileSuccess } from "@/lib/mobileApiResponse";
import { mobileBookingConfigDataSchema } from "@servonas/shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const requestId = newMobileRequestId();
  try {
    const { businessId } = await params;
    const context = await createMobileAuthorizationContext(request);
    const workspace = requireMobileWorkspace(context, businessId);
    if (!canManageCustomers(workspace.membershipRole)) throw new MobileApiError("FORBIDDEN", "Office booking access is required.", 403);
    if (!workspace.availableCapabilities.includes("financial_dashboard")) throw new MobileApiError("FORBIDDEN", "Financial access is required.", 403);
    const db = getSupabaseAdmin();
    if (!db) throw new MobileApiError("SERVICE_UNAVAILABLE", "Booking configuration is unavailable.", 503);
    const config = await loadMobileBookingConfig(db, businessId);
    if (!config) throw new MobileApiError("FORBIDDEN", "This workspace is unavailable.", 403);
    return mobileSuccess(mobileBookingConfigDataSchema.parse(config), requestId);
  } catch (error) {
    return handleMobileApiError(error, requestId);
  }
}
