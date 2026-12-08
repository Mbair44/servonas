import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
export type SafeGoogleBusinessConnection={status:string;location_title:string|null;google_account_id:string|null;google_location_id:string|null;retry_after_at:string|null};
/** Call only after requireWorkspace has authenticated and resolved businessId. */
export async function loadSafeGoogleBusinessConnection(businessId:string){
 const admin=getSupabaseAdmin();
 if(!admin)return{data:null,error:new Error("Google Business connection storage is unavailable.")};
 const {data,error}=await admin.from("business_google_profile_connections").select("status,location_title,google_account_id,google_location_id,retry_after_at").eq("business_id",businessId).maybeSingle();
 return {data:data as SafeGoogleBusinessConnection|null,error};
}
