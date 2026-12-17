"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";

export async function saveBookingManagerEligibility(slug:string,form:FormData){
 const {supabase,business,user,role,isPlatformAdmin}=await requireWorkspace(slug);
 const target=String(form.get("userId")??"");
 if(isPlatformAdmin||!["owner","admin"].includes(role)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target))
  redirect(`/app/${encodeURIComponent(slug)}/settings/notifications?error=Permission%20denied`);
 // The authenticated RPC independently checks actor and target roles.
 const {error}=await supabase.rpc("set_booking_notification_settings",{p_business:business.id,p_user:target,p_receive:null,p_privacy:null,p_manager:form.get("enabled")==="on"});
 if(error)redirect(`/app/${encodeURIComponent(slug)}/settings/notifications?error=Settings%20could%20not%20be%20saved`);
 const path=`/app/${encodeURIComponent(slug)}/settings/notifications`;
 revalidatePath(path);
 redirect(path+"?success=Manager%20eligibility%20saved");
}
