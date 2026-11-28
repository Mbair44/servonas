import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {allocateShift,summarizeAllocations,type CompensationRate} from "@/lib/timekeeping";

/** Server-only: reads persisted inputs and is the sole snapshot producer. */
export async function calculateTimecardApproval(businessId:string,employeeId:string,payPeriodId:string){
 const db=getSupabaseAdmin();if(!db)throw new Error("Trusted database access is unavailable.");
 const {data:period}=await db.from("pay_periods").select("starts_on,ends_on").eq("business_id",businessId).eq("id",payPeriodId).single();
 if(!period)throw new Error("Pay period not found.");
 const [{data:settings},{data:shifts},{data:rates},{data:corrections}]=await Promise.all([
  db.from("business_timekeeping_settings").select("time_zone,workweek_start_day,workweek_start_time,weekly_overtime_threshold_minutes,updated_at").eq("business_id",businessId).single(),
  db.from("time_shifts").select("id,clock_in_at,clock_out_at,status,updated_at,time_breaks(started_at,ended_at,paid,status,updated_at)").eq("business_id",businessId).eq("employee_id",employeeId).gte("clock_in_at",`${period?.starts_on}T00:00:00Z`).lte("clock_in_at",`${period?.ends_on}T23:59:59Z`),
  db.from("employee_compensation_rates").select("compensation_type,amount_cents,currency,effective_start_date,effective_end_date,created_at").eq("business_id",businessId).eq("employee_id",employeeId),
  db.from("time_correction_requests").select("id,status,updated_at").eq("business_id",businessId).eq("employee_id",employeeId).in("status",["requested","approved"]),
 ]);
 if(!settings)throw new Error("Timekeeping settings not found.");
 if((shifts??[]).some(s=>s.status==="open"||(s.time_breaks??[]).some((b:any)=>b.status==="open")))throw new Error("Resolve open shifts and breaks before approval.");
 if((corrections??[]).length)throw new Error("Resolve pending corrections before approval.");
 const allocations=(shifts??[]).flatMap(s=>allocateShift({clockInAt:s.clock_in_at,clockOutAt:s.clock_out_at,breaks:(s.time_breaks??[]).map((b:any)=>({startedAt:b.started_at,endedAt:b.ended_at,paid:b.paid}))},{timeZone:settings.time_zone,workweekStartDay:settings.workweek_start_day,workweekStartTime:settings.workweek_start_time,weeklyOvertimeThresholdSeconds:settings.weekly_overtime_threshold_minutes*60,payPeriodStartsOn:period.starts_on,payPeriodEndsOn:period.ends_on},(rates??[]).map(r=>({compensationType:r.compensation_type,amountCents:r.amount_cents,currency:r.currency,effectiveStartDate:r.effective_start_date,effectiveEndDate:r.effective_end_date} as CompensationRate))));
 if(allocations.some(a=>a.review))throw new Error(`Approval blocked: ${[...new Set(allocations.map(a=>a.review).filter(Boolean))].join(", ")}.`);
 const weeks=summarizeAllocations(allocations,settings.weekly_overtime_threshold_minutes*60),total=allocations.reduce((n,a)=>n+a.payableSeconds,0),regular=weeks.reduce((n,w)=>n+w.regularSeconds,0),overtime=weeks.reduce((n,w)=>n+w.overtimeSeconds,0);
 return {regular_seconds:regular,overtime_seconds:overtime,total_payable_seconds:total,compensation_allocations:allocations,settings:{...settings,pay_period:period,weeks},gross_earnings_cents:null};
}
