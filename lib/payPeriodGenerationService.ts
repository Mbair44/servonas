import "server-only";
import { createSupabaseServerClient } from "@/lib/supabaseServer";

export type GeneratedPayPeriod={
 id:string;
 starts_on:string;
 ends_on:string;
 scheduled_payday:string|null;
 schedule_revision_id:string|null;
};

/**
 * Server-only entry point for an authenticated workspace user. Authorization,
 * tenant ownership and schedule compatibility are enforced again inside the
 * database transaction; callers cannot write pay periods directly.
 */
export async function generatePayPeriods(input:{businessId:string;asOfDate?:string;periodCount?:number}):Promise<GeneratedPayPeriod[]>{
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)throw new Error("Sign in is required to generate pay periods.");
 const count=input.periodCount??4;
 if(!Number.isInteger(count)||count<1||count>24)throw new Error("Choose between 1 and 24 pay periods.");
 const {data,error}=await supabase.rpc("generate_pay_periods",{
  p_business_id:input.businessId,
  p_as_of_date:input.asOfDate??null,
  p_period_count:count,
 });
 if(error)throw new Error(error.code==="42501"?"Only owners and administrators can generate pay periods.":error.message||"Pay periods could not be generated.");
 return (data??[]) as GeneratedPayPeriod[];
}
