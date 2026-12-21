import {getSupabaseAdmin} from "../supabaseAdmin.ts";
import {assertCanAccess} from "../entitlements/service.ts";

/** Provider readiness and customer consent are additional, independent checks. */
export async function requireSmsMessagingEntitlement(businessId:string) {
 const db=getSupabaseAdmin();
 if(!db) throw new Error("SMS entitlement storage is unavailable.");
 await assertCanAccess(db,businessId,"sms_messaging");
}
