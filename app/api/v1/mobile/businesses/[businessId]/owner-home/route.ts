import { ownerManagerDashboardDataSchema } from "@servonas/shared";
import { createMobileAuthorizationContext, MobileApiError, newMobileRequestId, requireMobileWorkspace } from "@/lib/mobileApi";
import { handleMobileApiError, mobileError, mobileSuccess } from "@/lib/mobileApiResponse";
import { active, localDayBounds, mobileBusiness, requireOffice, summary } from "@/lib/mobileReadModels";

export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const requestId = newMobileRequestId();
  try {
    const { businessId } = await params, context = await createMobileAuthorizationContext(request), workspace = requireMobileWorkspace(context, businessId);
    requireOffice(workspace); const business = await mobileBusiness(context, businessId), day = localDayBounds(business.timezone);
    // Exact count requests cover the complete tenant day. The list remains bounded.
    const dayJobs=()=>context.supabase.from("jobs").select("id",{count:"exact",head:true})
      .eq("business_id",businessId).eq("is_deleted",false).gte("starts_at",day.start).lt("starts_at",day.end);
    const [jobsResult, total, progressing, unassigned, pending, tech] = await Promise.all([
      context.supabase.from("jobs").select("id,business_id,job_number,title,status,priority,starts_at,arrival_window_start,arrival_window_end,service_address,assigned_technician_id,booking_source,customers!jobs_customer_tenant_fk(first_name,last_name,company_name),services!jobs_service_tenant_fk(name),service_locations!jobs_service_location_tenant_fk(street_address,city,state)").eq("business_id",businessId).eq("is_deleted",false).gte("starts_at",day.start).lt("starts_at",day.end).order("starts_at").limit(100),
      dayJobs().not("status","in","(canceled,declined)"),
      dayJobs().in("status",["en_route","arrived","in_progress"]),
      dayJobs().in("status",active).is("assigned_technician_id",null),
      dayJobs().eq("status","pending").eq("booking_source","website"),
      context.supabase.from("technician_profiles").select("id",{count:"exact",head:true})
        .eq("business_id",businessId).eq("is_active",true).eq("is_technician",true)
        .eq("can_be_assigned_jobs",true).in("technician_status",["assigned","en_route","on_site"]),
    ]);
    if ([jobsResult,total,progressing,unassigned,pending,tech].some(r=>r.error) ||
        [total,progressing,unassigned,pending,tech].some(r=>r.count==null))
      throw new MobileApiError("SERVICE_UNAVAILABLE","Dashboard data is temporarily unavailable.",503,true);
    const jobs=jobsResult.data??[];
    const operational={asOfDate:day.date,timezone:business.timezone,jobsToday:total.count!,
      inProgressJobs:progressing.count!,unassignedJobs:unassigned.count!,pendingBookings:pending.count!,
      techniciansWorking:tech.count!,todayJobs:jobs.filter((job:any)=>!["canceled","declined"].includes(job.status))
       .map((job:any)=>{const value:any=summary(job);delete value.assignmentRole;return value;})};
    const data = ownerManagerDashboardDataSchema.parse({ workspace, generatedAt: new Date().toISOString(), operational, financial: null });
    return mobileSuccess(data, requestId);
  } catch (error) { return handleMobileApiError(error, requestId); }
}
const unsupported = () => mobileError(new MobileApiError("NOT_FOUND", "This method is not supported.", 405), newMobileRequestId(), { headers: { allow: "GET" } });
export const POST = unsupported; export const PUT = unsupported; export const PATCH = unsupported; export const DELETE = unsupported;
