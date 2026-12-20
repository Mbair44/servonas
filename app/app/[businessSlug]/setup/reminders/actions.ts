"use server";
import {redirect} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
export async function setReminders(slug:string,enabled:boolean){
 const {business,role,supabase}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")throw new Error("Access denied");
 const {error}=await supabase.rpc("set_onboarding_reminders",{p_business:business.id,p_enabled:enabled});
 if(error)redirect(`/app/${encodeURIComponent(slug)}/setup?notice=reminders-unavailable`);
 redirect(`/app/${encodeURIComponent(slug)}/setup/reminders`);
}
