"use server";
import {revalidatePath} from "next/cache";
import {requireWorkspace} from "@/lib/workspace";
export async function setDashboardDismissed(slug:string,dismissed:boolean){
 const {supabase,business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")throw new Error("Access denied.");
 const {error}=await supabase.rpc("set_dashboard_setup_dismissed",{p_business:business.id,p_dismissed:dismissed});
 if(error)throw new Error("Setup preferences could not be saved.");
 revalidatePath(`/app/${slug}`);
}
