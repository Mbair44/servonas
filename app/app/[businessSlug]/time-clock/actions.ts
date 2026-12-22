"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
const href=(slug:string,message:string)=>`/app/${slug}/time-clock?error=${encodeURIComponent(message)}`;
export async function punch(slug:string,kind:"in"|"out"|"break_start"|"break_end",form:FormData){
 const {supabase,business}=await requireWorkspace(slug),requestId=String(form.get("requestId")??"");
 if(!/^[0-9a-f-]{36}$/i.test(requestId))redirect(href(slug,"Invalid punch request."));
 const now=new Date().toISOString();
 let location=null;
 if(form.get("location")){try{location=JSON.parse(String(form.get("location")));}catch{redirect(href(slug,"Invalid location. Try again."));}}
 const call=kind==="in"||kind==="out"?supabase.rpc("timekeeping_punch_with_location",{p_business_id:business.id,p_occurred_at:now,p_client_request_id:requestId,p_kind:kind,p_source:"web",p_location:location}):supabase.rpc("timekeeping_break",{p_business_id:business.id,p_occurred_at:now,p_client_request_id:requestId,p_paid:form.get("paid")==="on",p_start:kind==="break_start"});
 const {error}=await call;if(error){console.error("Timekeeping punch failed",{businessId:business.id,code:error.code});redirect(href(slug,error.code==="22023"?"Current location is required. Check browser permissions and retry.":error.code==="23505"?"That punch has already been recorded.":error.code==="P0002"?"There is no matching active shift or break.":"Punch could not be recorded."));}
 revalidatePath(`/app/${slug}/time-clock`);redirect(`/app/${slug}/time-clock?success=${encodeURIComponent("Punch recorded.")}`);
}
export async function saveTimekeepingSettings(slug:string,form:FormData){
 const {supabase,business,user,role}=await requireWorkspace(slug);if(!canManageBusiness(role))redirect(`/app/${slug}/time-clock/settings?error=${encodeURIComponent("Only owners and administrators can configure timekeeping.")}`);
 const cadence=String(form.get("payPeriodCadence")??""),day=Number(form.get("workweekStartDay")),threshold=Math.round(Number(form.get("overtimeHours"))*60),anchor=String(form.get("payPeriodAnchorDate")??"")||null;
 if(!["weekly","biweekly","semimonthly","monthly"].includes(cadence)||!Number.isInteger(day)||day<0||day>6||!Number.isInteger(threshold)||threshold<0||threshold>10080)redirect(`/app/${slug}/time-clock/settings?error=${encodeURIComponent("Enter valid timekeeping settings.")}`);
 const payload={business_id:business.id,enabled:form.get("enabled")==="on",time_zone:String(form.get("timeZone")??"America/Phoenix"),workweek_start_day:day,workweek_start_time:String(form.get("workweekStartTime")??"00:00"),pay_period_cadence:cadence,pay_period_anchor_date:anchor,weekly_overtime_threshold_minutes:threshold,capture_punch_location:form.get("capturePunchLocation")==="on",updated_by:user.id};
 const {error}=await supabase.from("business_timekeeping_settings").upsert(payload,{onConflict:"business_id"});if(error)redirect(`/app/${slug}/time-clock/settings?error=${encodeURIComponent("Timekeeping settings could not be saved.")}`);revalidatePath(`/app/${slug}/time-clock`);redirect(`/app/${slug}/time-clock/settings?success=${encodeURIComponent("Timekeeping settings saved.")}`);
}
