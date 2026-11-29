"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {canManageBusiness} from "@/lib/access";
import {validatePayPeriodDraft} from "@/lib/payPeriodSchedule";
import {requireWorkspace} from "@/lib/workspace";

const destination=(slug:string,key:"success"|"error",message:string)=>`/app/${slug}/time-clock/pay-periods?${key}=${encodeURIComponent(message)}`;
export async function savePayPeriodSchedule(slug:string,form:FormData){
 const {supabase,business,role}=await requireWorkspace(slug);
 if(!canManageBusiness(role))redirect(destination(slug,"error","Only owners and administrators can save pay periods."));
 const draft={cadence:String(form.get("cadence")??""),anchorDate:String(form.get("anchorDate")??""),effectiveStartDate:String(form.get("effectiveStartDate")??""),paydayOffsetDays:Number(form.get("paydayOffsetDays"))},errors=validatePayPeriodDraft(draft);
 if(errors.length)redirect(destination(slug,"error",errors[0]));
 const {error}=await supabase.rpc("save_pay_period_schedule_revision",{p_business_id:business.id,p_cadence:draft.cadence,p_anchor_date:draft.anchorDate,p_effective_start_date:draft.effectiveStartDate,p_payday_offset_days:draft.paydayOffsetDays});
 if(error){const message=error.code==="42501"?"Only owners and administrators can save pay periods.":error.code==="23514"||error.code==="22023"?error.message:"Pay schedule could not be saved. Refresh and try again.";redirect(destination(slug,"error",message));}
 revalidatePath(`/app/${slug}/time-clock/pay-periods`);revalidatePath(`/app/${slug}/timecards`);redirect(destination(slug,"success","Pay schedule saved. Pay periods have not been generated yet."));
}
