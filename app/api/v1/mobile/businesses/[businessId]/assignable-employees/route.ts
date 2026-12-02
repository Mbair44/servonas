import { canManageCustomers } from "@/lib/access";
import { loadMobileAssignableEmployees } from "@/lib/mobileAssignableEmployees";
import { createMobileAuthorizationContext, MobileApiError, newMobileRequestId, requireMobileWorkspace } from "@/lib/mobileApi";
import { handleMobileApiError, mobileSuccess } from "@/lib/mobileApiResponse";
import { mobileAssignableEmployeesDataSchema } from "@servonas/shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const requestId = newMobileRequestId();
  try {
    const { businessId } = await params;
    const context = await createMobileAuthorizationContext(request);
    const workspace = requireMobileWorkspace(context, businessId);
    if (!canManageCustomers(workspace.membershipRole)) throw new MobileApiError("FORBIDDEN", "Office assignment access is required.", 403);
    return mobileSuccess(mobileAssignableEmployeesDataSchema.parse({ employees: await loadMobileAssignableEmployees(context.supabase, businessId) }), requestId);
  } catch (error) {
    return handleMobileApiError(error, requestId);
  }
}
