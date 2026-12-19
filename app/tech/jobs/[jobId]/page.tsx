import {CompleteJobButton} from "@/components/CompleteJobButton";
import {workflowEnforced,workflowTransitions,activeCompletionStatuses} from "@/lib/jobs/workflowPolicy";
import {jobReturnContext} from "@/lib/jobs/rentalReturn";
import type {JobStatus} from "@/lib/jobStatusTransitions";
import { RentalEquipmentManifestSection } from "@/components/RentalEquipmentManifestSection";
import { readAuthorizedRentalManifest } from "@/lib/rentalEquipmentManifestServer";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { formatBusinessDateTime } from "@/lib/bookingTime";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import TechnicianPaymentForm from "@/components/TechnicianPaymentForm";
import TechnicianLiveLocation from "@/components/TechnicianLiveLocation";
import {PoolVisitForm} from "@/components/PoolVisitForm";
import {hasIndustryCapability} from "@/lib/industryCapabilities";
import {defaultPoolChemicals,defaultPoolChecklist,defaultPoolChemistryFields} from "@/lib/poolService";
import { addTechnicianNote,recordTechnicianPayment, removeTechnicianPhoto, savePoolServiceLog, saveTechnicianRentalManifest, transitionTechnicianJob, uploadTechnicianPhoto } from "../../actions";
import { normalizeOperationalPaymentSummary } from "@/lib/financial/operationalPaymentSummary";

const relation = <T,>(value: T | T[] | null) => Array.isArray(value) ? value[0] ?? null : value;
const nextAction: Record<string, { status: string; label: string }> = {
  arrived: { status: "in_progress", label: "Start job" },
  in_progress: { status: "completed", label: "Complete job" },
};

export default async function TechnicianJobDetail({ params, searchParams }: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<{ error?: string; success?: string;paymentLink?:string }>;
}) {
  const { jobId } = await params;
  const query = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/tech/jobs/${jobId}`)}`);
  const { data: profiles } = await supabase.from("technician_profiles").select("id").eq("member_user_id", user.id).eq("is_active", true).eq("is_technician", true);
  const ids = (profiles ?? []).map((profile) => profile.id);
  if (!ids.length) notFound();
  const {data:assignment}=await supabase.from("job_assignments").select("id").eq("job_id",jobId).eq("is_active",true).in("technician_id",ids).limit(1).maybeSingle();
  if(!assignment)notFound();
  const { data: job, error } = await supabase.from("jobs").select("id,business_id,customer_id,service_location_id,job_number,title,description,internal_notes,status,priority,starts_at,ends_at,arrival_window_start,arrival_window_end,service_address,assigned_technician_id,customers!jobs_customer_tenant_fk(first_name,last_name,phone),service_locations!jobs_service_location_tenant_fk(location_name,street_address,unit,city,state,postal_code,access_instructions,gate_code,parking_notes,pets_present,property_notes),services!jobs_service_tenant_fk(name),businesses(name,timezone,industry_profile)")
    .eq("id", jobId).eq("is_deleted", false).maybeSingle();
  if (error) {
    console.error("Technician job detail query failed", { code: error.code, jobId, userId: user.id });
    throw new Error("The assigned job could not be loaded.");
  }
  if (!job) notFound();
  const business = relation(job.businesses),isPool=hasIndustryCapability(business?.industry_profile,"poolServiceLogs");
  const [{ data: history }, { data: notes }, { data: photoRows },{data:collection},{data:poolSettings},{data:poolChemicals},{data:poolChecklist},{data:poolLog}] = await Promise.all([
    supabase.from("job_timeline_events").select("id,event_type,summary,actor_name,occurred_at,employees!job_timeline_actor_employee_fk(preferred_name)").eq("job_id", jobId).eq("business_id", job.business_id).order("occurred_at", { ascending: false }),
    supabase.from("job_notes").select("id,body,note_type,author_name,created_at,updated_at,employees!job_notes_author_employee_fk(preferred_name)").eq("job_id", jobId).eq("business_id", job.business_id).order("created_at", { ascending: false }),
    supabase.from("job_photos").select("id,storage_path,caption,photo_type,uploaded_by,created_at").eq("job_id", jobId).eq("business_id", job.business_id).order("created_at", { ascending: false }),
    supabase.rpc("technician_operational_payment_summary_v2",{p_job_id:jobId}),
    isPool?supabase.from("pool_service_settings").select("enabled_chemistry_fields").eq("business_id",job.business_id).maybeSingle():Promise.resolve({data:null}),
    isPool?supabase.from("pool_chemical_catalog").select("id,name,default_unit").eq("business_id",job.business_id).eq("active",true).order("sort_order"):Promise.resolve({data:[]}),
    isPool?supabase.from("pool_checklist_templates").select("id,label").eq("business_id",job.business_id).eq("active",true).order("sort_order"):Promise.resolve({data:[]}),
    isPool?supabase.from("pool_service_logs").select("*").eq("business_id",job.business_id).eq("job_id",jobId).maybeSingle():Promise.resolve({data:null}),
  ]);
  const [{data:poolCompleted},{data:poolChemicalRows}]=poolLog?await Promise.all([supabase.from("pool_service_log_checklist").select("checklist_template_id").eq("business_id",job.business_id).eq("pool_service_log_id",poolLog.id).eq("completed",true),supabase.from("pool_service_log_chemicals").select("chemical_name,amount,unit,estimated_cost_cents").eq("business_id",job.business_id).eq("pool_service_log_id",poolLog.id)]):[{data:[]},{data:[]}];
  const photos = await Promise.all((photoRows ?? []).map(async (photo) => {
    const { data } = await supabase.storage.from("job-photos").createSignedUrl(photo.storage_path, 3600);
    return { ...photo, url: data?.signedUrl ?? null };
  }));
  const customer = relation(job.customers), location = relation(job.service_locations), service = relation(job.services);
  const timezone = business?.timezone ?? "America/Phoenix";
  const address = location ? [location.street_address, location.unit, location.city, location.state, location.postal_code].filter(Boolean).join(", ") : job.service_address ?? "";
  const enforced=await workflowEnforced(supabase,job.business_id);
  const canComplete=workflowTransitions(job.status as JobStatus,enforced).includes("completed")&&job.status!=="completed";
  const equipment=canComplete?await jobReturnContext(supabase,job.business_id,jobId):null;
  const action = nextAction[job.status];
  const manifest = await readAuthorizedRentalManifest({ businessId: job.business_id, jobId });
  // The browser resubmits this value unchanged if it retries the same form post.
  const statusRequestId = randomUUID();
  const noteRequestId = randomUUID();
  return <main className="tech-shell"><header className="tech-detail-header"><Link href="/tech">← Today’s jobs</Link><div className="tech-header-actions"><Link href="/app">Main app</Link><span className={`job-status ${job.status}`}>{job.status.replaceAll("_", " ")}</span></div></header>
    {query.error&&<div className="workspace-notice error">{query.error}</div>}{query.success&&<div className="workspace-notice success">{query.success}</div>}
    <section className="tech-hero"><small>Job #{job.job_number}</small><h1>{job.title}</h1><p>{service?.name || "Custom work"} · {job.priority} priority</p><TechnicianLiveLocation jobId={jobId} status={job.status}/>{canComplete?<CompleteJobButton action={transitionTechnicianJob.bind(null,jobId)} hasException={equipment?.hasException} manifest={equipment?.returned?undefined:equipment?.manifest} fingerprint={equipment?.fingerprint} requestId={statusRequestId}/>:null}{job.status==="en_route"?<><button type="button" className="sv-button sv-full" disabled>Start job</button><p className="tech-status-help">Start Job unlocks automatically when your location confirms you have arrived.</p></>:action&&job.status!=="dispatched"&&action.status!=="completed"?<form action={transitionTechnicianJob.bind(null,jobId)}><input type="hidden" name="status" value={action.status}/><input type="hidden" name="requestId" value={statusRequestId}/><button className="sv-button sv-full">{action.label}</button></form>:!action&&<p className="tech-status-help">{job.status==="completed"?"Work completed":job.status==="scheduled"||job.status==="confirmed"?"Waiting for office dispatch":""}</p>}</section>
    <section className="tech-section tech-detail-grid"><article><span className="sv-kicker">Appointment</span><h2>{job.starts_at?formatBusinessDateTime(job.starts_at,timezone):"Unscheduled"}</h2>{job.arrival_window_start&&<p>Arrival window: {new Intl.DateTimeFormat("en-US",{timeZone:timezone,hour:"numeric",minute:"2-digit"}).format(new Date(job.arrival_window_start))}–{new Intl.DateTimeFormat("en-US",{timeZone:timezone,hour:"numeric",minute:"2-digit"}).format(new Date(job.arrival_window_end!))}</p>}</article><article><span className="sv-kicker">Customer</span><h2>{customer?.first_name} {customer?.last_name}</h2>{customer?.phone&&<a className="sv-button sv-secondary" href={`tel:${customer.phone}`}>Call customer</a>}</article></section>
    <section className="tech-section"><span className="sv-kicker">Service location</span><h2>{location?.location_name || "Service address"}</h2><p>{address||"No address provided"}</p>{address&&<a className="sv-button sv-secondary" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer">Open navigation</a>}<div className="tech-property-grid"><div><b>Access instructions</b><span>{location?.access_instructions||"None"}</span></div><div><b>Gate code</b><span>{location?.gate_code||"None"}</span></div><div><b>Parking</b><span>{location?.parking_notes||"None"}</span></div><div><b>Pets</b><span>{location?.pets_present?"Pets present":"No pets noted"}</span></div><div className="wide"><b>Property notes</b><span>{location?.property_notes||"None"}</span></div></div></section>
    <section className="tech-section"><span className="sv-kicker">Work details</span><h2>Description</h2><p className="tech-prewrap">{job.description||"No description provided."}</p><h2>Job notes</h2>{notes?.length?<div className="job-note-list">{notes.map((note)=><article key={note.id}><div><b>{note.note_type.replaceAll("_"," ")}</b><span>{relation(note.employees)?.preferred_name||note.author_name} · {formatBusinessDateTime(note.created_at,timezone)}{note.updated_at!==note.created_at?" · edited":""}</span></div><p className="tech-prewrap">{note.body}</p></article>)}</div>:<p>{job.internal_notes||"No notes yet."}</p>}<form className="tech-action-form" action={addTechnicianNote.bind(null,jobId)}><input type="hidden" name="requestId" value={noteRequestId}/><label>Add technician note<textarea required name="note" rows={3} maxLength={4000}/></label><button className="sv-button sv-secondary">Add note</button></form></section>
    <RentalEquipmentManifestSection manifest={manifest} action={job.status==="canceled"?undefined:saveTechnicianRentalManifest.bind(null,jobId)} timeZone={timezone}/>
    {isPool&&<PoolVisitForm log={poolLog} enabledFields={poolSettings?.enabled_chemistry_fields??defaultPoolChemistryFields} chemicals={poolChemicals?.length?poolChemicals:defaultPoolChemicals.map((name,index)=>({id:`default-${index}`,name,default_unit:null}))} checklist={poolChecklist?.length?poolChecklist:defaultPoolChecklist.map((label,index)=>({id:`default-${index}`,label}))} completedTasks={new Set((poolCompleted??[]).map(item=>item.checklist_template_id).filter(Boolean))} chemicalRows={poolChemicalRows??[]} action={savePoolServiceLog.bind(null,jobId)}/>}
    {(() => { const payment = normalizeOperationalPaymentSummary(collection); const labels = { no_payment_required:"No payment required", fully_paid:"Payment confirmed", outstanding_balance:"Outstanding balance", payment_required_before_delivery:"Payment required before delivery", office_attention_required:"Office attention required", financial_state_unavailable:"Unable to verify payment — Contact office" } as const; return <section className="tech-section"><span className="sv-kicker">Payment status</span><h2>{labels[payment.paymentState]}</h2>{payment.paymentState === "financial_state_unavailable" || payment.paymentState === "office_attention_required" ? <p>The financial state could not be verified safely. Contact the office.</p> : payment.collectionAuthorized && payment.authorizedAmountCents ? <><p>Collect only the authorized amount using cash or check.</p><TechnicianPaymentForm action={recordTechnicianPayment.bind(null,jobId)} balance={(payment.authorizedAmountCents/100).toFixed(2)}/></> : <p>{payment.paymentState === "outstanding_balance" ? "An outstanding balance exists, but employee collection is not authorized. Contact the office." : "No employee collection is authorized for this job."}</p>}</section>; })()}
    <section className="tech-section"><span className="sv-kicker">Field documentation</span><h2>Job photos</h2><form className="tech-action-form" action={uploadTechnicianPhoto.bind(null,jobId)}><label>Photo<input required name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment"/></label><label>Type<select name="photoType" defaultValue="general"><option value="before">Before</option><option value="after">After</option><option value="general">General</option></select></label><label>Caption<input name="caption" maxLength={200}/></label><button className="sv-button sv-secondary">Upload photo</button></form>{photos.length?<div className="tech-photo-grid">{photos.map((photo)=>photo.url&&<figure key={photo.id}><a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={photo.caption||`${photo.photo_type} job photo`}/></a><figcaption><b>{photo.photo_type}</b>{photo.caption&&<span>{photo.caption}</span>}{photo.uploaded_by===user.id&&<form action={removeTechnicianPhoto.bind(null,jobId)}><input type="hidden" name="photoId" value={photo.id}/><button className="text-button">Remove</button></form>}</figcaption></figure>)}</div>:<p>No photos yet.</p>}</section>
    <section className="tech-section"><span className="sv-kicker">Activity</span><h2>Job timeline</h2><div className="tech-timeline">{history?.length?history.map((item)=><article key={item.id}><div><b>{item.summary}</b><p>{relation(item.employees)?.preferred_name||item.actor_name}</p></div><time>{formatBusinessDateTime(item.occurred_at,timezone)}</time></article>):<p>No activity recorded yet.</p>}</div></section>
  </main>;
}
