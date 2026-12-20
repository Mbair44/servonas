import type {SupabaseClient} from "@supabase/supabase-js";
import type {SetupGoal,SetupProgress} from "../personalizedSetup";
import {STARTER_MANUAL_BOOKING_LIMIT} from "./catalog";
export type ReadinessTask={id:string;label:string;complete:boolean|null;href:string;deferred:boolean};
const definitions:Record<SetupGoal,{label:string;path:string}>={
 inventory:{label:"Add your first rental item",path:"/rental-inventory"},
 bookings:{label:"Create your first manual booking",path:"/assisted-booking"},
 website:{label:"Publish your website",path:"/website"},
 online_bookings:{label:"Enable online bookings",path:"/booking"},
 payments:{label:"Connect payments",path:"/setup/payments"},
 communications:{label:"Configure communications",path:"/settings/communications"},
 employees:{label:"Invite employees",path:"/team"},
};
export function readinessTasks(slug:string,setup:Pick<SetupProgress,"goals"|"task_states">,status:Partial<Record<SetupGoal|"business",boolean|null>>):ReadinessTask[]{
 const base="/app/"+encodeURIComponent(slug);
 const tasks:ReadinessTask[]=setup.goals.length?[{id:"business",label:"Complete business settings",complete:status.business??null,href:base+"/settings",deferred:false}]:[];
 for(const id of setup.goals){const d=definitions[id];if(d)tasks.push({id,label:d.label,complete:status[id]??null,href:base+d.path,deferred:setup.task_states[id]==="deferred"});}
 return tasks;
}
export function usageNotice(consumed:number,limit=STARTER_MANUAL_BOOKING_LIMIT){
 const remaining=Math.max(0,limit-consumed);
 return consumed>=limit?{level:"reached" as const,remaining,message:"Your free booking allowance is used. Upgrade or wait for the next billing cycle to create another manual booking."}:
 consumed===limit-1?{level:"one" as const,remaining,message:"One free manual booking remaining."}:
 consumed===limit-2?{level:"near" as const,remaining,message:"Two free manual bookings remaining."}:null;
}
export async function loadStarterUsage(db:SupabaseClient,businessId:string){
 const now=new Date().toISOString();
 const {data:profile,error}=await db.from("business_pricing_profiles").select("plan_key,rollout_enabled,billing_anchor_at").eq("business_id",businessId).maybeSingle();
 if(error)return null;
 let anchor:string|null=null;
 if(profile?.rollout_enabled&&profile.plan_key!=="legacy"){
  if(profile.plan_key!=="starter")return null;
  anchor=profile.billing_anchor_at;
 }
 if(!anchor){
  const {data:entitlement,error:e}=await db.from("business_entitlements").select("starts_at").eq("business_id",businessId)
   .eq("entitlement_key","starter").eq("status","active").eq("source","system").contains("metadata",{provisioned_by:"self_service"})
   .lte("starts_at",now).or(`ends_at.is.null,ends_at.gt.${now}`).order("starts_at",{ascending:false}).limit(1).maybeSingle();
  if(e||!entitlement)return null;
  anchor=entitlement.starts_at;
 }
 if(!anchor)return null;
 const {data:bounds,error:be}=await db.rpc("pricing_billing_cycle_bounds",{p_anchor:anchor,p_at:now});
 const b=Array.isArray(bounds)?bounds[0]:bounds;
 if(be||!b)return null;
 const {data:rows,error:le}=await db.from("manual_booking_usage_ledger").select("state").eq("business_id",businessId)
  .eq("cycle_starts_at",b.cycle_starts_at).in("state",["reserved","consumed"]);
 if(le||!rows)return null;
 const consumed=rows.filter(r=>r.state==="consumed").length,reserved=rows.filter(r=>r.state==="reserved").length;
 return {start:b.cycle_starts_at as string,end:b.cycle_ends_at as string,consumed,reserved,limit:STARTER_MANUAL_BOOKING_LIMIT,
  remaining:Math.max(0,STARTER_MANUAL_BOOKING_LIMIT-consumed-reserved)};
}
export async function loadReadinessStatus(db:SupabaseClient,b:string,goals:SetupGoal[],business:{address_line1?:string|null;timezone?:string|null}){
 const status:Partial<Record<SetupGoal|"business",boolean|null>>={business:Boolean(business.address_line1&&business.timezone)};
 const count=async(table:string,filter:(q:any)=>any)=>{
  const {count,error}=await filter(db.from(table).select("business_id",{count:"exact",head:true}).eq("business_id",b));
  return error?null:(count??0)>0;
 };
 const single=async(table:string,field:string)=>{
  const {data,error}=await db.from(table).select(field).eq("business_id",b).maybeSingle();
  return error?null:!!(data as unknown as Record<string,unknown>|null)?.[field];
 };
 await Promise.all(goals.map(async g=>{
  if(g==="inventory")status[g]=await count("inventory_items",q=>q.eq("active",true));
  if(g==="bookings")status[g]=await count("bookings",q=>q.not("assisted_request_key","is",null));
  if(g==="website"){const {data,error}=await db.from("business_website_settings").select("status").eq("business_id",b).maybeSingle();status[g]=error?null:data?.status==="published";}
  if(g==="online_bookings")status[g]=await single("booking_settings","enabled");
  if(g==="payments")status[g]=await single("business_payment_accounts","charges_enabled");
  if(g==="employees")status[g]=await count("business_members",q=>q.neq("role","owner"));
  if(g==="communications"){
   const [sms,prefs]=await Promise.all([single("business_inbound_sms_settings","enabled"),db.from("business_notification_preferences").select("google_reviews_enabled,marketing_enabled,payments_enabled").eq("business_id",b).maybeSingle()]);
   status[g]=sms===null||prefs.error?null:!!(sms||prefs.data?.google_reviews_enabled||prefs.data?.marketing_enabled||prefs.data?.payments_enabled);
  }
 }));
 return status;
}
