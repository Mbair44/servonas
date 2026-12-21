"use server";

import {canManageBusiness} from "@/lib/access";
import {generatePayPeriods} from "@/lib/payPeriodGenerationService";
import {tenantLocalDate} from "@/lib/timecardCalculations";
import {requireWorkspaceCapability} from "@/lib/workspace";

export type TimecardsInitialization={ok:boolean;generated?:boolean;reason?:"disabled"|"missing_schedule"|"future_schedule"|"failed";message?:string;futureStart?:string};

/**
 * A POST-only initializer. Rendering a Timecards page never creates periods;
 * this action only invokes the locked PP2 generator for an owner/admin.
 */
export async function ensureTimecardPayPeriods(slug:string):Promise<TimecardsInitialization>{
 const {supabase,business,role}=await requireWorkspaceCapability(slug,"timekeeping");
 if(!canManageBusiness(role))return {ok:false,reason:"failed",message:"Only owners and administrators can generate pay periods."};
 const {data:settings}=await supabase.from("business_timekeeping_settings").select("enabled,time_zone").eq("business_id",business.id).maybeSingle();
 if(!settings?.enabled)return {ok:false,reason:"disabled",message:"Timekeeping is disabled for this workspace."};
 const timeZone=settings.time_zone??business.timezone??"UTC",today=tenantLocalDate(new Date(),timeZone);
 const [{data:revisions},{data:periods}]=await Promise.all([
  supabase.from("pay_period_schedule_revisions").select("effective_start_date").eq("business_id",business.id).order("effective_start_date",{ascending:true}),
  supabase.from("pay_periods").select("id,starts_on,ends_on").eq("business_id",business.id).gte("ends_on",today),
 ]);
 const active=(revisions??[]).filter(revision=>revision.effective_start_date<=today).at(-1),future=(revisions??[]).find(revision=>revision.effective_start_date>today);
 if(!active)return future?{ok:false,reason:"future_schedule",futureStart:future.effective_start_date,message:`This pay schedule starts on ${future.effective_start_date}.`}:{ok:false,reason:"missing_schedule",message:"Set up a pay schedule before reviewing timecards."};
 const current=(periods??[]).some(period=>period.starts_on<=today&&period.ends_on>=today);
 if(current&&(periods??[]).length>=4)return {ok:true,generated:false};
 try{await generatePayPeriods({businessId:business.id,periodCount:4});return {ok:true,generated:true};}
 catch(error){return {ok:false,reason:"failed",message:error instanceof Error?error.message:"Pay periods could not be generated. Refresh and retry."};}
}
