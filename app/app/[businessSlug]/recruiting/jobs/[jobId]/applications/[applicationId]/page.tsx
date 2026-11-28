import Link from "next/link";
import {WorkspaceNav} from "../../../../../WorkspaceNav";
import {canManageRecruiting} from "@/lib/access";
import {careerLabel,jobApplicationStatuses} from "@/lib/recruiting";
import {requireWorkspace} from "@/lib/workspace";
import {addApplicationNote,updateApplicationStatus} from "../../../../actions";

export default async function ApplicationDetail({params,searchParams}:{params:Promise<{businessSlug:string;jobId:string;applicationId:string}>;searchParams:Promise<{success?:string;error?:string}>}){
 const {businessSlug,jobId,applicationId}=await params,q=await searchParams,{supabase,business,role}=await requireWorkspace(businessSlug);
 if(!canManageRecruiting(role))return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><div className="workspace-notice error">Permission denied.</div></section></main>;
 const [{data:app},{data:notes},{data:history},{data:hire}]=await Promise.all([
  supabase.from("job_applications").select("*,job_postings(title)").eq("business_id",business.id).eq("job_posting_id",jobId).eq("id",applicationId).maybeSingle(),
  supabase.from("job_application_notes").select("id,body,created_at,created_by,profiles(full_name,email)").eq("business_id",business.id).eq("application_id",applicationId).order("created_at",{ascending:false}),
  supabase.from("job_application_status_history").select("previous_status,status,changed_at,changed_by").eq("business_id",business.id).eq("application_id",applicationId).order("changed_at",{ascending:false}),
  supabase.from("recruiting_hires").select("employee_id,hired_at,hired_by,invitation_status").eq("business_id",business.id).eq("application_id",applicationId).maybeSingle(),
 ]);
 if(!app)return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><div className="workspace-notice error">Application not found.</div></section></main>;
 const job=Array.isArray(app.job_postings)?app.job_postings[0]:app.job_postings;
 return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content">
  <header className="epic3-header"><div><Link href={`/app/${businessSlug}/recruiting/applications`}>Applications</Link><h1>{app.first_name} {app.last_name}</h1><p>{job?.title} · Submitted {new Date(app.created_at).toLocaleString()}</p></div><div><a className="sv-button sv-secondary" href={`mailto:${app.email}`}>Email applicant</a> <a className="sv-button sv-secondary" href={`tel:${app.phone}`}>Call applicant</a></div></header>
  {q.success&&<div className="workspace-notice success">{q.success}</div>}{q.error&&<div className="workspace-notice error">{q.error}</div>}
  <section className="workspace-panel"><dl><div><dt>Email</dt><dd>{app.email}</dd></div><div><dt>Phone</dt><dd>{app.phone}</dd></div><div><dt>City</dt><dd>{app.city}</dd></div><div><dt>Availability</dt><dd>{app.availability}</dd></div><div><dt>Weekend availability</dt><dd>{app.weekend_availability?"Yes":"No"}</dd></div><div><dt>Valid driver&apos;s license</dt><dd>{app.drivers_license_confirmed?"Confirmed":"No"}</dd></div></dl><h2>Experience</h2><p style={{whiteSpace:"pre-wrap"}}>{app.relevant_experience}</p><h2>Interest</h2><p style={{whiteSpace:"pre-wrap"}}>{app.interest_statement}</p>{app.resume_storage_path&&<a className="sv-button" href={`/api/recruiting/${businessSlug}/applications/${applicationId}/resume`}>Download résumé</a>}</section>
  <section className="workspace-panel"><h2>Hiring status</h2><form action={updateApplicationStatus.bind(null,businessSlug,jobId,applicationId)}><select name="status" defaultValue={app.status}>{jobApplicationStatuses.map(status=><option key={status} value={status}>{careerLabel(status)}</option>)}</select><button className="sv-button">Update status</button></form>
   {hire?<div className="workspace-notice success"><p>Hired {new Date(hire.hired_at).toLocaleDateString()} · invitation {hire.invitation_status.replaceAll("_"," ")}</p><Link className="sv-button" href={`/app/${businessSlug}/team/${hire.employee_id}`}>View employee</Link></div>:app.status==="hired"?<Link className="sv-button" href={`/app/${businessSlug}/recruiting/jobs/${jobId}/applications/${applicationId}/hire`}>Hire &amp; onboard</Link>:null}
   <h3>Status history</h3>{(history??[]).map((item,index)=><p key={index}>{item.previous_status?`${careerLabel(item.previous_status)} → `:""}{careerLabel(item.status)} · {new Date(item.changed_at).toLocaleString()}</p>)}</section>
  <section className="workspace-panel"><h2>Internal notes</h2><form action={addApplicationNote.bind(null,businessSlug,jobId,applicationId)}><textarea required name="body" rows={4} maxLength={12000}/><button className="sv-button">Add note</button></form>{(notes??[]).map(note=>{const profile=Array.isArray(note.profiles)?note.profiles[0]:note.profiles;return <article key={note.id}><strong>{profile?.full_name||profile?.email||"Team member"}</strong><small> · {new Date(note.created_at).toLocaleString()}</small><p style={{whiteSpace:"pre-wrap"}}>{note.body}</p></article>;})}</section>
 </section></main>;
}
