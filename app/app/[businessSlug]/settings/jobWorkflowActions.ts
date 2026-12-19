"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {requireWorkspace} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
import {workflowRoles} from "@/lib/jobs/workflowPolicy";

export async function saveJobWorkflow(slug:string,form:FormData){
 const {supabase,business,role}=await requireWorkspace(slug);
 const path=`/app/${slug}/settings/operations`;
 if(!["owner","admin"].includes(role))redirect(`${path}?error=Permission+denied`);
 const roles=[...new Set(form.getAll("roles").map(String))];
 if(roles.some(r=>!workflowRoles.some(v=>v===r)))redirect(`${path}?error=Invalid+roles`);
 const {error}=await supabase.from("business_job_workflow_settings").upsert({
  business_id:business.id,enforce_operational_workflow:form.get("enforce")==="on",
  enforced_roles:roles,updated_at:new Date().toISOString()
 },{onConflict:"business_id"});
 if(error)redirect(`${path}?error=Job+workflow+settings+could+not+be+saved`);
 revalidatePath(path);
 redirect(`${path}?success=Job+workflow+settings+saved`);
}
