import {createHash,createHmac} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {validateJobSchedule} from "../jobScheduling";

async function appointmentScheduleAvailable(db:SupabaseClient,offer:any){
 if(!offer?.technicianId)return true;
 return !(await validateJobSchedule({supabase:db as never,businessId:offer.businessId,timeZone:offer.timeZone,
  startsAt:new Date(offer.startsAt),endsAt:new Date(offer.endsAt),technicianId:offer.technicianId,
  excludeJobId:offer.jobId}));
}

export async function validateAppointmentConfirmationSchedule(db:SupabaseClient,businessId:string,jobId:string){
 const {data,error}=await db.rpc("get_booking_appointment_schedule",{p_business:businessId,p_job:jobId});
 if(error||(data&&!(await appointmentScheduleAvailable(db,data))))throw new Error("The appointment schedule could not be verified.");
}

export function appointmentTokenHash(token:string){
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
 return createHash("sha256").update(token).digest("hex");
}

// Stable across retries, scoped to the tenant and request. The token is never
// stored in the database. Rotating the server key invalidates outstanding links.
export function appointmentOfferToken(businessId:string,requestId:string){
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!key)throw Error("Appointment acceptance is unavailable.");
 return createHmac("sha256",key).update(`jira171-appointment:${businessId}:${requestId}`).digest("base64url");
}

export async function createAppointmentOffer(db:SupabaseClient,input:{
 businessId:string;requestId:string;source:"customer"|"manual";actorId:string|null;
 channel:"missed_call_recovery"|"assistant";payload:Record<string,unknown>;
}){
 const token=appointmentOfferToken(input.businessId,input.requestId);
 const {data,error}=await db.rpc("create_booking_appointment_offer",{
  p_business:input.businessId,p_request:input.requestId,p_source:input.source,p_actor:input.actorId,
  p_channel:input.channel,p_payload:input.payload,p_hash:appointmentTokenHash(token),
 });
 const offer=Array.isArray(data)?data[0]:data;
 if(error||!offer?.job_id)throw Error("The appointment offer could not be created.");
 const origin=(process.env.NEXT_PUBLIC_SITE_URL||"https://servonas.com").replace(/\/$/,"");
 return {id:offer.job_id as string,jobNumber:offer.job_number,state:offer.offer_state as string,
  url:offer.offer_state==="proposed"?`${origin}/appointment/${token}`:null};
}

export async function resolveAppointmentOffer(db:SupabaseClient,token:string,accept:boolean){
 const hash=appointmentTokenHash(token);
 if(!hash)return "unavailable";
 if(accept){
  const {data:offer,error}=await db.rpc("get_booking_appointment_offer",{p_hash:hash});
  if(error)throw new Error("The appointment could not be checked.");
  if(offer&&["proposed","accepted"].includes(offer.state)&&!(await appointmentScheduleAvailable(db,offer)))return "unavailable";
 }
 const {data,error}=await db.rpc("resolve_booking_appointment_offer",{p_hash:hash,p_accept:accept});
 if(error)throw Error("The appointment could not be updated.");
 return typeof data==="string"?data:"unavailable";
}
