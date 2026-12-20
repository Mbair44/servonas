"use server";
import {redirect} from "next/navigation";
import {verifyUnsubscribe} from "@/lib/onboardingSupport/reminders";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
export async function unsubscribe(token:string){
 const pair=verifyUnsubscribe(token,process.env.ONBOARDING_REMINDER_SIGNING_SECRET??""),db=getSupabaseAdmin();
 if(!pair||!db)redirect("/onboarding-reminders/unsubscribe");
 const {error}=await db.rpc("disable_onboarding_reminders",{p_business:pair[0],p_user:pair[1]});
 if(error)redirect("/onboarding-reminders/unsubscribe");
 redirect("/onboarding-reminders/unsubscribe?done=1");
}
