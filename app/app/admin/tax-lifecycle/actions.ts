"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {isServonasPlatformAdmin} from "@/lib/platformAccess";
const path="/app/admin/tax-lifecycle";
export async function updateTaxLifecycle(form:FormData){
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser();
 if(!await isServonasPlatformAdmin(user))redirect("/app");
 const value=(key:string)=>String(form.get(key)??"").trim();
 const action=value("action"),reason=value("reason"),businessId=value("businessId");
 const errorRedirect=(message:string):never=>redirect(path+"?error="+encodeURIComponent(message));
 if(value("confirmation")!=="CONFIRM"||reason.length<5||reason.length>500)errorRedirect("Enter CONFIRM and an administrative reason.");
 let result;
 if(action==="recheck"){
  if(!/^[0-9a-f-]{36}$/i.test(businessId)||!/^[0-9a-f-]{36}$/i.test(value("bookingId")))errorRedirect("Invalid booking or business ID.");
  result=await db.rpc("admin_recheck_forward_tax_booking",{p_business_id:businessId,p_booking_id:value("bookingId"),p_reason:reason});
 }else if(action==="global_pause"||action==="global_resume"){
  result=await db.rpc("admin_set_tax_lifecycle_global_pause",{p_paused:action==="global_pause",p_reason:reason});
 }else{
  if(!["activate","pause","resume"].includes(action)||!/^[0-9a-f-]{36}$/i.test(businessId))errorRedirect("Invalid tenant action.");
  const date=value("startAt");
  if(action==="activate"&&(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(date)||!Number.isFinite(Date.parse(date+"Z"))))errorRedirect("Enter an activation date and time in UTC.");
  result=await db.rpc("admin_set_tax_lifecycle_tenant",{p_business_id:businessId,p_action:action,p_start_at:action==="activate"?new Date(date+"Z").toISOString():null,p_reason:reason});
 }
 if(result.error){console.error("Tax lifecycle control change rejected",{action,businessId,code:result.error.code});errorRedirect("Change rejected. Check authorization, activation time and connected-account readiness.");}
 revalidatePath(path);redirect(path+"?success="+encodeURIComponent("Change saved and audited."));
}
