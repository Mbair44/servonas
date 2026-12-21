import {getSupabaseAdmin} from "../supabaseAdmin.ts";
import {getCurrentEntitlement} from "../entitlements/service.ts";
import {evaluateCapability} from "../entitlements/evaluate.ts";

/** Legacy workspaces without an entitlement still use the Twilio access gate. */
export async function requireSmsMessagingEntitlement(businessId:string){
 const db=getSupabaseAdmin();if(!db)throw new Error("SMS entitlement storage is unavailable.");
 const entitlement=await getCurrentEntitlement(db,businessId);
 if(entitlement&&!evaluateCapability(entitlement,"sms_messaging").allowed)
  throw new Error("SMS messaging is not included in this workspace's current entitlement.");
}
