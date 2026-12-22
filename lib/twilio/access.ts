import {getSupabaseAdmin} from "../supabaseAdmin.ts";
import {assertCanAccess} from "../entitlements/service.ts";
import type {CapabilityCode} from "../entitlements/catalog.ts";

export async function isBusinessTwilioEnabled(businessId:string, capability:Extract<CapabilityCode,"sms_messaging"|"voice_calling">="sms_messaging") {
 const db=getSupabaseAdmin(); if(!db)return false;
 try {
  await assertCanAccess(db,businessId,capability);
  const {data,error}=await db.from("business_twilio_access").select("enabled").eq("business_id",businessId).maybeSingle();
  return !error && data?.enabled===true;
 } catch { return false; }
}
export async function requireBusinessTwilioEnabled(businessId:string, capability:Extract<CapabilityCode,"sms_messaging"|"voice_calling">="sms_messaging") {
 if(!await isBusinessTwilioEnabled(businessId,capability)) throw new Error("Twilio is not enabled for this business.");
}
