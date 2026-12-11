"use server";

import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {canManageRecruiting} from "@/lib/access";
import {defaultApplicantRetentionDays,defaultRecruitingPrivacyNoticeVersion,isEmploymentType,isJobApplicationStatus,normalizeJobSlug} from "@/lib/recruiting";
import {requireWorkspace} from "@/lib/workspace";
import {createAndDeliverEmployeeInvitation} from "../team/actions";

const text=(form:FormData,key:string)=>String(form.get(key)??"").trim();
const checked=(form:FormData,key:string)=>form.get(key)==="on";
const destination=(slug:string,path:string,kind:"error"|"success",message:string)=>`/app/${encodeURIComponent(slug)}/recruiting${path}?${kind}=${encodeURIComponent(message)}`;

async function recruitingWorkspace(slug:string){
 const context=await requireWorkspace(slug);
 if(!canManageRecruiting(context.role))redirect(`/app/${encodeURIComponent(slug)}`);
 return context;
}

function jobValues(form:FormData){
 const title=text(form,"title"),slug=normalizeJobSlug(text(form,"slug")||title),location=text(form,"location"),employmentType=text(form,"employmentType"),compensation=text(form,"compensation"),description=text(form,"description"),qualifications=text(form,"qualifications");
 return {title,slug,location,employmentType,compensation,description,qualifications};
}
function draftError(value:ReturnType<typeof jobValues>){
 if(!value.title||!value.slug||!value.location||!value.description||!isEmploymentType(value.employmentType))return "Add a title, URL slug, location, employment type, and description before saving a draft.";
 return null;
}
function publishError(value:ReturnType<typeof jobValues>){
 const base=draftError(value);if(base)return base;
 if(!value.compensation||!value.qualifications)return "Add compensation and qualifications before publishing this job.";
 return null;
}

export async function saveJobPosting(slug:string,jobId:string|undefined,form:FormData){
 const {supabase,business,user}=await recruitingWorkspace(slug),intent=text(form,"intent"),value=jobValues(form),editing=Boolean(jobId);
 const target=editing?`/jobs/${encodeURIComponent(jobId!)}`:"/jobs/new";
 if(!value.slug)return redirect(destination(slug,target,"error","Enter a URL slug."));
 const {data:existing}=editing?await supabase.from("job_postings").select("id,status,slug").eq("business_id",business.id).eq("id",jobId!).maybeSingle():{data:null};
 if(editing&&!existing)return redirect(destination(slug,"","error","Job posting not found."));
 if(existing&&existing.status!=="draft"&&existing.slug!==value.slug)return redirect(destination(slug,target,"error","Published and closed job URLs cannot be changed."));
 const error=intent==="publish"?publishError(value):draftError(value);
 if(error)return redirect(destination(slug,target,"error",error));
 const now=new Date().toISOString(),status=intent==="publish"?"published":existing?.status==="published"?"published":existing?.status==="closed"?"closed":"draft";
 // The form uses camelCase names, while PostgREST accepts only the database
 // column names. Keep this mapping explicit so an invalid form key can never
 // be forwarded as an unknown column on create or edit.
 const payload={business_id:business.id,title:value.title,slug:value.slug,location:value.location,employment_type:value.employmentType,compensation_text:value.compensation||null,description:value.description,qualifications:value.qualifications,status,published_at:status==="published"?(existing?.status==="published"?undefined:now):null,closed_at:status==="closed"?undefined:null,updated_at:now,updated_by:user.id,...(!editing?{created_by:user.id}: {})};
 if(editing){
  const {error:writeError}=await supabase.from("job_postings").update(payload).eq("business_id",business.id).eq("id",jobId!);
  if(writeError)return redirect(destination(slug,target,"error",writeError.code==="23505"?"That job URL is already in use.":"Job posting could not be saved."));
 }else{
  const {data:created,error:writeError}=await supabase.from("job_postings").insert(payload).select("id").single();
  if(writeError||!created)return redirect(destination(slug,target,"error",writeError?.code==="23505"?"That job URL is already in use.":"Job posting could not be created."));
  revalidatePath(`/app/${slug}/recruiting`);
  return redirect(destination(slug,`/jobs/${created.id}`,"success",status==="published"?"Job posting published.":"Draft saved."));
 }
 revalidatePath(`/app/${slug}/recruiting`);revalidatePath(`/app/${slug}/recruiting/jobs/${jobId}`);
 redirect(destination(slug,target,"success",status==="published"?"Job posting published.":"Changes saved."));
}

export async function closeJobPosting(slug:string,jobId:string){
 const {supabase,business,user}=await recruitingWorkspace(slug),now=new Date().toISOString();
 const {data,error}=await supabase.from("job_postings").update({status:"closed",closed_at:now,updated_at:now,updated_by:user.id}).eq("business_id",business.id).eq("id",jobId).eq("status","published").select("id").maybeSingle();
 if(error||!data)return redirect(destination(slug,`/jobs/${jobId}`,"error","Only a published job can be closed."));
 revalidatePath(`/app/${slug}/recruiting`);revalidatePath(`/app/${slug}/recruiting/jobs/${jobId}`);
 redirect(destination(slug,`/jobs/${jobId}`,"success","Job posting closed. Existing applications were preserved."));
}

export async function publishExistingJobPosting(slug:string,jobId:string){
 const {supabase,business,user}=await recruitingWorkspace(slug);
 const {data:job}=await supabase.from("job_postings").select("title,slug,location,employment_type,compensation_text,description,qualifications,status").eq("business_id",business.id).eq("id",jobId).maybeSingle();
 if(!job)return redirect(destination(slug,"","error","Job posting not found."));
 if(job.status!=="draft")return redirect(destination(slug,"","error","Only draft job postings can be published."));
 const error=publishError({title:job.title,slug:job.slug,location:job.location,employmentType:job.employment_type,compensation:job.compensation_text??"",description:job.description,qualifications:job.qualifications});
 if(error)return redirect(destination(slug,`/jobs/${jobId}`,"error",error));
 const {error:writeError}=await supabase.from("job_postings").update({status:"published",published_at:new Date().toISOString(),updated_by:user.id}).eq("business_id",business.id).eq("id",jobId).eq("status","draft");
 if(writeError)return redirect(destination(slug,`/jobs/${jobId}`,"error","Job posting could not be published."));
 revalidatePath(`/app/${slug}/recruiting`);revalidatePath(`/app/${slug}/recruiting/jobs/${jobId}`);
 redirect(destination(slug,`/jobs/${jobId}`,"success","Job posting published."));
}

export async function saveRecruitingSettings(slug:string,form:FormData){
 const {supabase,business,user}=await recruitingWorkspace(slug),retention=Number(text(form,"applicantRetentionDays")||defaultApplicantRetentionDays),email=text(form,"notificationEmail").toLowerCase()||null;
 if(!Number.isInteger(retention)||retention<30||retention>3650)return redirect(destination(slug,"/settings","error","Retention must be between 30 and 3,650 days."));
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return redirect(destination(slug,"/settings","error","Enter a valid notification email."));
 const settings={careers_enabled:checked(form,"careersEnabled"),show_careers_nav_link:checked(form,"showCareersNavLink"),show_careers_footer_link:checked(form,"showCareersFooterLink"),notification_email:email,applicant_retention_days:retention,privacy_notice_version:defaultRecruitingPrivacyNoticeVersion,updated_by:user.id};
 // Each business receives this row from the foundation migration. Update it
 // directly so a routine settings save does not depend on upsert conflict
 // handling; retain a narrowly scoped create fallback for older tenants.
 const {data:updated,error:updateError}=await supabase.from("business_recruiting_settings").update(settings).eq("business_id",business.id).select("business_id").maybeSingle();
 if(updateError){console.error("Recruiting settings update failed",{businessId:business.id,code:updateError.code,message:updateError.message,details:updateError.details,hint:updateError.hint});return redirect(destination(slug,"/settings","error","Careers settings could not be saved. Please try again."));}
 if(!updated){const {error:createError}=await supabase.from("business_recruiting_settings").insert({business_id:business.id,...settings});if(createError){console.error("Recruiting settings creation failed",{businessId:business.id,code:createError.code,message:createError.message,details:createError.details,hint:createError.hint});return redirect(destination(slug,"/settings","error","Careers settings could not be saved. Please try again."));}}
 revalidatePath(`/app/${slug}/recruiting/settings`);revalidatePath(`/app/${slug}/recruiting`);revalidatePath("/sites/[siteSlug]/careers","page");revalidatePath("/sites/domain/[domain]/careers","page");redirect(destination(slug,"/settings","success","Careers settings saved."));
}

export async function updateApplicationStatus(slug:string,jobId:string,applicationId:string,form:FormData){
 const {supabase,business,user}=await recruitingWorkspace(slug),status=text(form,"status");
 if(!isJobApplicationStatus(status))redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"error","Choose a valid application status."));
 const {error}=await supabase.from("job_applications").update({status,status_updated_by:user.id}).eq("business_id",business.id).eq("job_posting_id",jobId).eq("id",applicationId);
 if(error)redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"error","Application status could not be updated."));
 revalidatePath(`/app/${slug}/recruiting`);revalidatePath(`/app/${slug}/recruiting/jobs/${jobId}/applications/${applicationId}`);redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"success","Application status updated."));
}
export async function addApplicationNote(slug:string,jobId:string,applicationId:string,form:FormData){
 const {supabase,business,user}=await recruitingWorkspace(slug),body=text(form,"body");if(!body||body.length>12000)redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"error","Enter an internal note."));
 const {error}=await supabase.from("job_application_notes").insert({business_id:business.id,application_id:applicationId,body,created_by:user.id});if(error)redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"error","Note could not be saved."));
 revalidatePath(`/app/${slug}/recruiting/jobs/${jobId}/applications/${applicationId}`);redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"success","Internal note added."));
}

export async function hireApplicant(slug:string,jobId:string,applicationId:string,form:FormData){
 const {supabase,business}=await recruitingWorkspace(slug),startDate=text(form,"startDate"),amount=Math.round(Number(text(form,"compensationAmount"))*100),employeeId=text(form,"existingEmployeeId")||null,roleId=text(form,"workforceRoleId")||null,workspaceRole=text(form,"workspaceAccessRole")||"staff",employeeType=text(form,"employeeType")||"other",jobTitle=text(form,"jobTitle"),compensationType=text(form,"compensationType");
 if(!startDate||!jobTitle||!['hourly','annual_salary'].includes(compensationType)||!Number.isSafeInteger(amount)||amount<1||!['staff','manager','admin'].includes(workspaceRole))redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"error","Complete a valid hiring configuration."));
 const {data,error}=await supabase.rpc("hire_recruiting_applicant",{p_application_id:applicationId,p_employee_id:employeeId,p_job_title:jobTitle,p_employee_type:employeeType,p_start_date:startDate,p_compensation_type:compensationType,p_amount_cents:amount,p_currency:"USD",p_workforce_role_id:roleId,p_workspace_access_role:workspaceRole});
 const hire=Array.isArray(data)?data[0]:data;if(error||!hire){console.error("Applicant hire failed",{businessId:business.id,applicationId,code:error?.code,message:error?.message});const message=error?.code==='23505'?"A matching employee already exists. Select that employee to link.":error?.code==='23514'?"Only applicants marked Hired can be onboarded.":"Applicant could not be onboarded.";redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"error",message));}
 if(form.get("sendInvitation")==="on"){const {data:employee}=await supabase.from("employees").select("email").eq("business_id",business.id).eq("id",hire.employee_id).maybeSingle();if(employee?.email){const invitation=await createAndDeliverEmployeeInvitation(slug,employee.email,workspaceRole,hire.employee_id,form.get("technicianAccess")==="on");if(!invitation.error){const {data:row}=await supabase.from("business_invitations").select("id").eq("business_id",business.id).ilike("email",employee.email).is("accepted_at",null).order("created_at",{ascending:false}).limit(1).maybeSingle();await supabase.from("recruiting_hires").update({invitation_id:row?.id??null,invitation_status:invitation.outcome==='sent'?'sent':'pending'}).eq("business_id",business.id).eq("id",hire.hire_id);await supabase.from("employee_onboarding").update({status:"invited",invitation_sent:true,updated_at:new Date().toISOString()}).eq("business_id",business.id).eq("employee_id",hire.employee_id);}}}
 revalidatePath(`/app/${slug}/recruiting`);revalidatePath(`/app/${slug}/team`);redirect(destination(slug,`/jobs/${jobId}/applications/${applicationId}`,"success",`Employee onboarded. View the employee record to continue setup.`));
}
