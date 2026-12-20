import Link from "next/link";
import {redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {minimalRegistrationEnabled,registrationName} from "@/lib/minimalRegistration";
import {MinimalRegistrationSetup} from "@/components/MinimalRegistrationSetup";
import {MinimalRegistrationLayout} from "@/components/MinimalRegistrationLayout";

export const dynamic="force-dynamic";
export default async function Start(){
 if(!minimalRegistrationEnabled())redirect("/setup");
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user?.email_confirmed_at)redirect("/login?next=/setup/start");
 const {data:draft,error}=await db.from("minimal_registration_drafts").select("business_name,version,business_id").eq("user_id",user.id).maybeSingle();
 if(error)return <MinimalRegistrationLayout title="Setup unavailable" identity="Please try again."><Link href="/app">Workspaces</Link></MinimalRegistrationLayout>;
 if(draft?.business_id){
  const {data:membership}=await db.from("business_members").select("business_id")
   .eq("user_id",user.id).eq("business_id",draft.business_id).eq("role","owner").maybeSingle();
  if(!membership)redirect("/app");
  const {data:business}=await db.from("businesses").select("name,slug").eq("id",membership.business_id).maybeSingle();
  if(!business)redirect("/app");
  return <MinimalRegistrationLayout title="Workspace ready" identity={`Signed in as ${user.email??"your verified account"}`}>
   <p><strong>{business.name}</strong> is ready. You can revisit your business details in workspace settings.</p>
   <div className="setup-links"><Link href={`/app/${encodeURIComponent(business.slug)}`}>Open workspace</Link>
    <Link href={`/app/${encodeURIComponent(business.slug)}/settings`}>Business settings</Link></div>
  </MinimalRegistrationLayout>;
 }
 const {count,error:membershipError}=await db.from("business_members").select("business_id",{count:"exact",head:true}).eq("user_id",user.id);
 if(membershipError||count===null||count>0)redirect("/app");
 const {data:available,error:availabilityError}=await db.rpc("minimal_registration_available");
 if(availabilityError||!available)return <MinimalRegistrationLayout title="Setup is paused" identity="Workspace registration is currently unavailable."><Link href="/app">Workspaces</Link></MinimalRegistrationLayout>;
 return <MinimalRegistrationLayout title="Create your workspace" identity={`Signed in as ${user.email??"your verified account"}`}>
  <p>Enter your business name to start. Website, online bookings and payments can be set up later.</p>
  <MinimalRegistrationSetup initialName={draft?.business_name??registrationName(user.user_metadata?.registration_business_name)}
   initialVersion={Number(draft?.version??0)}/>
 </MinimalRegistrationLayout>;
}
