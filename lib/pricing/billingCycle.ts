import type {SupabaseClient} from "@supabase/supabase-js";

// The same cycle anchor used for Starter booking allowances and fee tracking.
export async function loadBillingCycleBounds(db:SupabaseClient,businessId:string,now=new Date().toISOString(),preserveProfileAnchor=false){
 const {data:profile,error}=await db.from("business_pricing_profiles")
  .select("billing_anchor_at,rollout_enabled,plan_key").eq("business_id",businessId).maybeSingle();
 if(error)return null;
 let anchor=preserveProfileAnchor&&profile?.billing_anchor_at?profile.billing_anchor_at:
  profile?.rollout_enabled&&profile.plan_key!=="legacy"?profile.billing_anchor_at:null;
 if(!anchor){
  const {data:starter,error:starterError}=await db.from("business_entitlements").select("starts_at")
   .eq("business_id",businessId).eq("entitlement_key","starter").eq("status","active").eq("source","system")
   .contains("metadata",{provisioned_by:"self_service"}).lte("starts_at",now)
   .or(`ends_at.is.null,ends_at.gt.${now}`).order("starts_at",{ascending:false}).limit(1).maybeSingle();
  if(starterError||!starter?.starts_at)return null;
  anchor=starter.starts_at;
 }
 const {data,error:boundsError}=await db.rpc("pricing_billing_cycle_bounds",{p_anchor:anchor,p_at:now});
 const bounds=Array.isArray(data)?data[0]:data;
 if(boundsError||!bounds?.cycle_starts_at||!bounds?.cycle_ends_at)return null;
 return {start:bounds.cycle_starts_at as string,end:bounds.cycle_ends_at as string,profile};
}
