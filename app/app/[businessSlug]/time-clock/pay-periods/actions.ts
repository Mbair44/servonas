"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {canManageBusiness} from "@/lib/access";
import {generatePayPeriods} from "@/lib/payPeriodGenerationService";
import {validatePayPeriodDraft} from "@/lib/payPeriodSchedule";
import {tenantLocalDate} from "@/lib/timecardCalculations";
import {requireWorkspaceCapability} from "@/lib/workspace";

const destination=(slug:string,key:"success"|"error",message:string,extra="")=>`/app/${slug}/time-clock/pay-periods?${key}=${encodeURIComponent(message)}${extra}`;
async function generateCurrentPeriods(supabase:any,businessId:string,timeZone:string){
 const {data:revisions,error:revisionError}=await supabase.from("pay_period_schedule_revisions").select("effective_start_date").eq("business_id",businessId).order("effective_start_date",{ascending:false});
 if(revisionError)throw new Error("The saved pay schedule could not be verified.");
 const today=tenantLocalDate(new Date(),timeZone),active=(revisions??[]).find((revision:{effective_start_date:string})=>revision.effective_start_date<=today);
 if(!active){const next=(revisions??[]).at(-1) as {effective_start_date:string}|undefined;return {generated:false,futureStart:next?.effective_start_date??null};}
 await generatePayPeriods({businessId,periodCount:4});
 return {generated:true,futureStart:null};
}
export async function savePayPeriodSchedule(slug:string,form:FormData){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"timekeeping");
 if(!canManageBusiness(role))redirect(destination(slug,"error","Only owners and administrators can save pay periods."));
 const draft={cadence:String(form.get("cadence")??""),anchorDate:String(form.get("anchorDate")??""),effectiveStartDate:String(form.get("effectiveStartDate")??""),paydayOffsetDays:Number(form.get("paydayOffsetDays"))},errors=validatePayPeriodDraft(draft);
 if(errors.length)redirect(destination(slug,"error",errors[0]));
 const {error}=await supabase.rpc("save_pay_period_schedule_revision",{p_business_id:business.id,p_cadence:draft.cadence,p_anchor_date:draft.anchorDate,p_effective_start_date:draft.effectiveStartDate,p_payday_offset_days:draft.paydayOffsetDays});
 if(error){const message=error.code==="42501"?"Only owners and administrators can save pay periods.":error.code==="23514"||error.code==="22023"?error.message:"Pay schedule could not be saved. Refresh and try again.";redirect(destination(slug,"error",message));}
 const {data:settings}=await supabase.from("business_timekeeping_settings").select("time_zone").eq("business_id",business.id).maybeSingle();
 let result:{generated:boolean;futureStart:string|null};
 try{result=await generateCurrentPeriods(supabase,business.id,settings?.time_zone??business.timezone??"UTC");}
 catch(generationError){revalidatePath(`/app/${slug}/time-clock/pay-periods`);revalidatePath(`/app/${slug}/timecards`);redirect(destination(slug,"error",`Pay schedule was saved, but period generation failed: ${generationError instanceof Error?generationError.message:"refresh and retry."}`,"&scheduleSaved=1"));}
 revalidatePath(`/app/${slug}/time-clock/pay-periods`);revalidatePath(`/app/${slug}/timecards`);redirect(destination(slug,"success",result.generated?"Pay schedule saved and current plus upcoming pay periods generated.":`Pay schedule saved. It becomes active on ${result.futureStart}; periods will be generated when it takes effect.`));
}
export async function retryPayPeriodGeneration(slug:string){
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"timekeeping");
 if(!canManageBusiness(role))redirect(destination(slug,"error","Only owners and administrators can generate pay periods."));
 const {data:settings}=await supabase.from("business_timekeeping_settings").select("time_zone").eq("business_id",business.id).maybeSingle();
 let result:{generated:boolean;futureStart:string|null};
 try{result=await generateCurrentPeriods(supabase,business.id,settings?.time_zone??business.timezone??"UTC");}
 catch(error){redirect(destination(slug,"error",`Period generation failed: ${error instanceof Error?error.message:"Refresh and retry."}`,"&scheduleSaved=1"));}
 revalidatePath(`/app/${slug}/time-clock/pay-periods`);revalidatePath(`/app/${slug}/timecards`);redirect(destination(slug,"success",result.generated?"Pay periods generated.":`The next schedule does not take effect until ${result.futureStart}.`));
}
