import type {SupabaseClient} from "@supabase/supabase-js";

/** Resolve the current tenant grant at the time of a financial action.
 * Platform administrators are identified by the server's workspace resolver.
 */
export async function canUseFinancialControls(db:SupabaseClient,businessId:string,actorRole?:string):Promise<boolean>{
  if(actorRole==="platform_admin")return true;
  const {data,error}=await db.rpc("financial_authorization",{p_business_id:businessId});
  return !error&&data?.ordinary===true;
}
