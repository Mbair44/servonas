import {reminderDeliveryConfig} from "@/lib/onboardingSupport/delivery";
import {notFound} from "next/navigation";
import Link from "next/link";
import {requireWorkspace} from "@/lib/workspace";
import {setReminders} from "./actions";
export const dynamic="force-dynamic";
export default async function Reminders({params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{business,role,supabase}=await requireWorkspace(businessSlug);
 if(role!=="owner"&&role!=="admin")notFound();
 const {data,error}=await supabase.from("onboarding_reminder_preferences").select("enabled").eq("business_id",business.id).maybeSingle();
 if(error)notFound();
 return <main className="setup-shell"><section className="setup-card"><h1>Setup email reminders</h1>
 <p>Opt in to occasional reminders about your selected, unfinished setup goals. You can stop them at any time.</p>
 <p>{data?.enabled?"Reminders enabled":"Reminders disabled"}</p>
 {!reminderDeliveryConfig()&&<p>Email delivery is not available yet.</p>}
 <form action={setReminders.bind(null,businessSlug,!data?.enabled)}><button className="sv-button" disabled={!data?.enabled&&!reminderDeliveryConfig()}>{data?.enabled?"Stop reminders":"Enable reminders to my email"}</button></form>
 <Link href={`/app/${encodeURIComponent(businessSlug)}/setup`}>Back to setup</Link>
 </section></main>;
}
