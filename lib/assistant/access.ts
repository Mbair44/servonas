import {canAccess} from "@/lib/entitlements/service";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

export async function isBusinessAssistantEnabled(businessId:string){
 const admin=getSupabaseAdmin();
 if(!admin)return false;
 try{if(!await canAccess(admin,businessId,"ai_assistant"))return false;}catch{return false;}
 const {data,error}=await admin.from("business_ai_assistant_access").select("enabled").eq("business_id",businessId).maybeSingle();
 if(error){console.error("AI Assistant access check failed",{businessId,code:error.code});return false;}
 return data?.enabled===true;
}

export const assistantDisabledMessage="Servonas AI Assistant is not enabled for this workspace.";

/** Server-only operational ceiling. An absent setting disables provider calls. */
export async function reserveAssistantRequest(businessId:string){
 const raw=process.env.SERVONAS_AI_DAILY_REQUEST_CEILING;
 if(!raw||!/^\d+$/.test(raw))return false;
 const cap=Number(raw),db=getSupabaseAdmin();
 if(!db||!Number.isSafeInteger(cap)||cap<1||cap>100000)return false;
 const {data,error}=await db.rpc("p0_reserve_assistant_request",{p_business_id:businessId,p_daily_cap:cap});
 return !error&&data===true;
}
