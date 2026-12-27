import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import Link from "next/link";
import { notFound } from "next/navigation";
import JobForm from "@/components/JobForm";
import { canManageCustomers } from "@/lib/access";
import { requireWorkspace,resolveWorkspaceFinancialAccess } from "@/lib/workspace";
import { WorkspaceNav } from "../../../WorkspaceNav";
import { updateJob } from "../../actions";
import {changeJobStatus} from "../../actions";
import {randomUUID} from "node:crypto";
import {workflowEnforced,workflowTransitions} from "@/lib/jobs/workflowPolicy";
import {jobReturnContext} from "@/lib/jobs/rentalReturn";
import {completionCollectionAvailable} from "@/lib/financial/completionCollectionAvailability";
import type {JobStatus} from "@/lib/jobStatusTransitions";

function localInput(value: string | null, timeZone: string) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

export default async function EditJob({ params }: { params: Promise<{ businessSlug: string; jobId: string }> }) {
  const { businessSlug, jobId } = await params;
  const workspace=await requireWorkspace(businessSlug);
  const {supabase,business,role}=workspace;
  if (!canManageCustomers(role)) return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content"><div className="workspace-notice error">You do not have permission to edit jobs.</div></section></main>;
  const financialAccess=await resolveWorkspaceFinancialAccess(workspace);
  const db=getSupabaseAdmin();
  if(!db)throw new Error("Job editor is temporarily unavailable.");
  const [{ data: job }, { data: customers }, { data: locations }, { data: services }, { data: technicians },{data:priorJobs},{data:assignments},{data:rentalBooking},{data:rentalInventory}] = await Promise.all([
    db.from("jobs").select("id,job_number,title,status,customer_id,service_location_id,service_id,starts_at,ends_at,arrival_window_start,arrival_window_end,schedule_commitment,estimated_duration_minutes,priority,booking_source,assigned_technician_id,is_return_visit,return_visit_for_job_id,return_visit_reason,description,customer_notes,internal_notes").eq("id", jobId).eq("business_id", business.id).eq("is_deleted", false).maybeSingle(),
    supabase.from("customers").select("id,first_name,last_name,company_name").eq("business_id", business.id).eq("is_deleted", false).order("last_name"),
    supabase.from("service_locations").select("id,customer_id,location_name,street_address,city,state,default_technician_id").eq("business_id", business.id).eq("is_deleted", false).order("location_name"),
    supabase.from("services").select("id,name,duration_minutes").eq("business_id", business.id).eq("is_deleted", false).order("name"),
    supabase.from("assignable_technician_directory_v1").select("id,preferred_name").eq("business_id", business.id).eq("is_active", true).eq("is_technician", true).eq("can_be_assigned_jobs", true).order("preferred_name"),
    supabase.from("jobs").select("id,job_number,title,customer_id,starts_at").eq("business_id",business.id).eq("is_deleted",false).neq("id",jobId).order("starts_at",{ascending:false}).limit(500),
    supabase.from("job_assignments").select("technician_id,assignment_role,assigned_at").eq("business_id",business.id).eq("job_id",jobId).eq("is_active",true).order("assigned_at"),
    supabase.from("bookings").select("id,booking_items(id,inventory_item_id,quantity,inventory_items(name))").eq("business_id",business.id).eq("job_id",jobId).maybeSingle(),
    supabase.from("inventory_items").select("id,name").eq("business_id",business.id).eq("active",true).order("name"),
  ]);
  if (!job) notFound();
  const enforced=await workflowEnforced(supabase,business.id);
  const canComplete=job.status!=="completed"&&workflowTransitions(job.status as JobStatus,enforced).includes("completed");
  const [equipment,canDefer]=canComplete?await Promise.all([
    jobReturnContext(supabase,business.id,jobId),
    completionCollectionAvailable(business.id,jobId,role,supabase),
  ]):[null,false];
  const completion=canComplete?{
    manifest:equipment?.returned?undefined:equipment?.manifest,
    fingerprint:equipment?.fingerprint,hasException:equipment?.hasException,
    requestId:randomUUID(),office:true,canDefer,
    reportAction:changeJobStatus.bind(null,businessSlug,jobId),
  }:undefined;
  const {data:financialJob}=financialAccess?await db.from("jobs").select("subtotal,tax_amount,discount_amount,payment_status,discount_snapshot").eq("business_id",business.id).eq("id",jobId).maybeSingle():{data:null};
  const formJob = {
    ...financialJob,
    ...job,
    starts_at_local: localInput(job.starts_at, business.timezone),
    ends_at_local: localInput(job.ends_at, business.timezone),
    arrival_window_start_local: localInput(job.arrival_window_start, business.timezone),
    arrival_window_end_local: localInput(job.arrival_window_end, business.timezone),
    technician_ids: assignments?.length ? assignments.sort((a,b)=>a.assignment_role==="primary"?-1:b.assignment_role==="primary"?1:0).map(item=>item.technician_id) : job.assigned_technician_id ? [job.assigned_technician_id] : [],
  };
  const rentalBookingItems=(rentalBooking?.booking_items??[]).map((item:any)=>({id:item.id,inventory_item_id:item.inventory_item_id,quantity:Number(item.quantity??1),name:(Array.isArray(item.inventory_items)?item.inventory_items[0]:item.inventory_items)?.name??"Rental item"}));
  const rentalInventoryChoices=[...(rentalInventory??[])];
  for(const item of rentalBookingItems)if(!rentalInventoryChoices.some(choice=>choice.id===item.inventory_item_id))rentalInventoryChoices.push({id:item.inventory_item_id,name:`${item.name} (current)`});
  return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile}/><section className="epic3-content">
    <header className="epic3-header"><div><small>Job #{job.job_number}</small><h1>Edit {job.title}</h1><p>All scheduling times are shown in {business.timezone}.</p></div><Link href={`/app/${businessSlug}/jobs/${jobId}`}>Back to job</Link></header>
    <section className="workspace-panel"><JobForm action={updateJob.bind(null, businessSlug, jobId)} customers={customers ?? []} locations={locations ?? []} services={services ?? []} technicians={technicians ?? []} priorJobs={priorJobs??[]} rentalBookingItems={rentalBookingItems} rentalInventory={rentalInventoryChoices} job={formJob} completion={completion} submitLabel="Save job" rentalDatePricing={rentalBooking?{slug:businessSlug,bookingId:rentalBooking.id}:undefined} linkedRentalBooking={Boolean(rentalBooking)} hideBilling={!financialAccess}/></section>
  </section></main>;
}
