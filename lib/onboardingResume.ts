import {minimalRegistrationEnabled} from "./minimalRegistration";
import type {SupabaseClient} from "@supabase/supabase-js";

// Only opted-in workspaces are eligible. A missing Phase 2 migration leaves
// existing sign-in behavior unchanged.
export async function onboardingResumeDestination(db:SupabaseClient,userId:string){
 if(minimalRegistrationEnabled()){
  const {data,error}=await db.from("minimal_registration_drafts").select("business_id").eq("user_id",userId).maybeSingle();
  if(!error&&data?.business_id)return "/app";
 }
 const {data:members,error}=await db.from("business_members").select("business_id")
  .eq("user_id",userId).in("role",["owner","admin"]);
 if(error||!members?.length)return null;
 const {data:states,error:stateError}=await db.from("customer_onboarding").select("business_id")
  .in("business_id",members.map(m=>m.business_id));
 if(stateError||!states?.length)return null;
 return states.length===1?`/setup?business=${encodeURIComponent(states[0].business_id)}`:"/setup";
}
