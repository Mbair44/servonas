"use server";
import {redirect} from "next/navigation";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {calculateTimecardApproval} from "@/lib/timecardApprovalService";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

/** Browser submits only record identifiers; every authoritative value is server-owned. */
export async function approveTimecard(slug:string,form:FormData){
 const {business,role}=await requireWorkspace(slug);
 if(!canManageBusiness(role))redirect(`/app/${slug}?error=${encodeURIComponent("Only owners and administrators can approve timecards.")}`);
 const employeeId=String(form.get("employeeId")??""),payPeriodId=String(form.get("payPeriodId")??"");
 if(!employeeId||!payPeriodId)redirect(`/app/${slug}?error=${encodeURIComponent("Employee and pay period are required.")}`);
 try{const snapshot=await calculateTimecardApproval(business.id,employeeId,payPeriodId);const db=getSupabaseAdmin();if(!db)throw new Error("Trusted database access is unavailable.");const revision=JSON.stringify(snapshot);const {error}=await db.rpc("approve_timecard",{p_business_id:business.id,p_employee_id:employeeId,p_pay_period_id:payPeriodId,p_source_revision:BigInt(0).toString(),p_snapshot:snapshot});if(error)throw error;}catch(error){const message=error instanceof Error?error.message:"Timecard approval could not be completed.";redirect(`/app/${slug}?error=${encodeURIComponent(message)}`);}redirect(`/app/${slug}?success=${encodeURIComponent("Timecard approved.")}`);
}
