import {ContextHelp} from "@/components/ContextHelp";
import Link from "next/link";
import {notFound} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {startSetup} from "./actions";
import {PersonalizedSetup} from "@/components/PersonalizedSetup";
import {validGoals,type SetupProgress} from "@/lib/personalizedSetup";
export const dynamic="force-dynamic";
export default async function Setup({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<Record<string,string|undefined>>}){
 const {businessSlug}=await params,{supabase,business,role}=await requireWorkspace(businessSlug);
 if(role!=="owner"&&role!=="admin")notFound();
 const {data,error}=await supabase.from("personalized_workspace_setup").select("goals,choice_made,task_states,version").eq("business_id",business.id).maybeSingle();
 if(error)notFound();
 if(!data)return <main className="setup-shell"><section className="setup-card"><h1>Personalized setup</h1>
  <p>Choose optional goals for this workspace. No features will be enabled automatically.</p>
  <form action={startSetup.bind(null,businessSlug)}><button className="sv-button">Start personalized setup</button></form>
  <a href={`/app/${encodeURIComponent(businessSlug)}`}>Go to dashboard</a></section></main>;
 if(!validGoals(data.goals))notFound();
 const {data:defaults}=await supabase.from("business_defaults_review").select("business_id").eq("business_id",business.id).maybeSingle();
 return <main className="setup-shell">{defaults&&<p className="setup-defaults-link"><Link href={`/app/${businessSlug}/setup/defaults`}>Customize your business</Link></p>}<p><Link href={`/app/${encodeURIComponent(businessSlug)}/setup/reminders`}>Manage setup email reminders</Link></p><ContextHelp topic="resume" slug={businessSlug}/><ContextHelp topic="tax" slug={businessSlug}/><PersonalizedSetup slug={business.slug} initial={data as SetupProgress} editGoals={(await searchParams).goals==="1"}/></main>;
}
