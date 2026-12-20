import {notFound,redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {requireWorkspace} from "@/lib/workspace";
import {resumePath} from "@/lib/onboardingSupport/reminders";
export const dynamic="force-dynamic";
export default async function Resume({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))notFound();
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect("/login?next="+encodeURIComponent("/onboarding-reminders/resume/"+slug));
 const {role}=await requireWorkspace(slug);if(role!=="owner"&&role!=="admin")notFound();
 redirect(resumePath(slug));
}
