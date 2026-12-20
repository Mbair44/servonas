import type {SupabaseClient} from "@supabase/supabase-js";
import {loadReadinessStatus} from "../pricing/dashboardReadiness";
import {validGoals} from "../personalizedSetup";
import {reminderHours,reminderGoals,resumePath,unsubscribeToken,reminderEmail} from "./reminders";
export function reminderDeliveryConfig(){
 const secret=process.env.ONBOARDING_REMINDER_SIGNING_SECRET, key=process.env.RESEND_API_KEY,from=process.env.EMAIL_FROM;
 const origin=process.env.NEXT_PUBLIC_SITE_URL;
 if(process.env.ONBOARDING_REMINDERS_ENABLED!=="true"||!secret||secret.length<32||!key||!from||!origin)return null;
 try{const url=new URL(origin);if(url.protocol!=="https:"||url.username||url.password)return null;
 return {secret,key,from,origin:url.origin,hours:reminderHours(process.env.ONBOARDING_REMINDER_HOURS)};}catch{return null;}
}
export async function processOnboardingReminders(db:SupabaseClient,send:typeof fetch=fetch,loadStatus:typeof loadReadinessStatus=loadReadinessStatus){
 const config=reminderDeliveryConfig();if(!config)return {enabled:false,processed:0};
 const {data,error}=await db.rpc("due_onboarding_reminders",{p_hours:config.hours,p_limit:100});
 if(error)throw new Error("Reminder candidates unavailable");
 let processed=0;
 for(const row of data??[]){
  if(!validGoals(row.goals))continue;
  const {data:business}=await db.from("businesses").select("address_line1,timezone").eq("id",row.business_id).maybeSingle();
  if(!business)continue;
  const status=await loadStatus(db,row.business_id,row.goals,business);
  const goals=reminderGoals(row.goals,row.task_states??{},status);
  const {data:claimed,error:claimError}=await db.rpc("claim_onboarding_reminder",{p_business:row.business_id,p_user:row.user_id,p_stage:row.stage,p_hours:config.hours,p_goals:row.goals,p_states:row.task_states??{},p_email:row.email});
  if(claimError||!claimed)continue;
  const finish=async(state:string,provider?:string)=>db.from("onboarding_reminder_deliveries").update({state,provider_id:provider??null}).eq("business_id",row.business_id).eq("stage",row.stage).eq("user_id",row.user_id);
  if(!goals.length){await finish("skipped");continue;}
  try{
   const token=unsubscribeToken(row.business_id,row.user_id,config.secret,Date.now()+90*86400000);
   const message=reminderEmail(goals,config.origin+"/onboarding-reminders/resume/"+resumePath(row.slug).split("/")[2],config.origin+"/onboarding-reminders/unsubscribe?token="+encodeURIComponent(token),row.stage);
   const response=await send("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+config.key,"Content-Type":"application/json","Idempotency-Key":"onboarding/"+row.business_id+"/"+row.stage},body:JSON.stringify({from:config.from,to:[row.email],...message})});
   const result=await response.json() as {id?:string};
   // A claimed delivery is never retried automatically after an ambiguous response.
   await finish(response.ok&&result.id?"sent":"uncertain",result.id);
  }catch{await finish("uncertain");}
  processed++;
 }
 return {enabled:true,processed};
}
