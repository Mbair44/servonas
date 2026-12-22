import {requireBusinessTwilioEnabled} from "./access";
import {getSupabaseAdmin} from "../supabaseAdmin.ts";
import {resolveTenantOutboundSender} from "./tenantOutboundSender.ts";

export const normalizeVoicePhone=(value:string)=>{const digits=value.replace(/\D/g,"");return digits.length===10?`+1${digits}`:digits.length===11&&digits.startsWith("1")?`+${digits}`:/^\+[1-9]\d{7,14}$/.test(value)?value:null;};
export const voiceXml=(value:string)=>value.replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&apos;"}[char]!));
export type VoiceTarget={employeeId:string;phone:string};
export type VoiceAnswerType="human"|"machine"|"fax"|"unknown";
export const voiceAnswerType=(value:string|null|undefined):VoiceAnswerType=>{
 const normalized=(value??"").trim().toLowerCase();
 if(normalized==="human")return "human";
 if(normalized.includes("machine"))return "machine";
 if(normalized==="fax")return "fax";
 return "unknown";
};

/**
 * A completed Twilio Dial only means its child leg ended. It does not prove
 * that Servonas accepted a human staff answer, because screening can hang up
 * a carrier voicemail or an unclassified answer before bridging.
 */
export function dialCompletionAction(input:{humanAccepted:boolean;dialCallStatus:string;fallback?:boolean}){
 return input.humanAccepted?"complete":"voicemail";
}

/**
 * `Number.url` runs on the staff child leg after it answers. It deliberately
 * screens for a keypad acceptance instead of trusting AMD: carrier voicemail
 * can answer a child leg, but it cannot press 1. `answerOnBridge` keeps the
 * original caller on normal ringback until a screened staff member is bridged.
 */
/**
 * The inbound `To` number is the active, tenant-owned Twilio number that
 * authenticated this webhook. Present it on the staff Dial leg so staff can
 * identify a business call without changing the customer's original `From`
 * number retained in the parent call record.
 */
export function inboundVoiceTwiml(input:{callId:string;businessId:string;callerId:string;targets:VoiceTarget[];timeout:number;record:boolean;origin:string}){
 const root=`${input.origin}/api/twilio/voice`,dialComplete=`${root}/dial-complete?parent=${encodeURIComponent(input.callId)}&business=${encodeURIComponent(input.businessId)}`;
 const numbers=input.targets.map(target=>{const query=`parent=${encodeURIComponent(input.callId)}&employee=${encodeURIComponent(target.employeeId)}&business=${encodeURIComponent(input.businessId)}`,legCallback=`${root}/leg-status?${query}`,screen=`${root}/staff-screen?${query}`;return `<Number statusCallback="${voiceXml(legCallback)}" statusCallbackEvent="initiated ringing answered completed" statusCallbackMethod="POST" machineDetection="Enable" machineDetectionTimeout="5" amdStatusCallback="${voiceXml(legCallback)}" url="${voiceXml(screen)}" method="POST">${voiceXml(target.phone)}</Number>`;}).join("");
 return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${voiceXml(input.callerId)}" answerOnBridge="true" timeout="${input.timeout}" action="${voiceXml(dialComplete)}" method="POST"${input.record?` record="record-from-answer-dual" recordingStatusCallback="${voiceXml(`${root}/voicemail-complete?parent=${encodeURIComponent(input.callId)}&business=${encodeURIComponent(input.businessId)}`)}"`:""}>${numbers}</Dial></Response>`;
}

/** The Dial action must always receive valid TwiML; notification work is separate. */
export function missedInboundVoiceTwiml(input:{callId:string;businessId:string;origin:string}){
 const callback=`${input.origin}/api/twilio/voice/voicemail-complete?parent=${encodeURIComponent(input.callId)}&business=${encodeURIComponent(input.businessId)}`;
 return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry we missed your call. Please leave a message after the beep.</Say><Record playBeep="true" maxLength="120" action="${voiceXml(callback)}" method="POST" recordingStatusCallback="${voiceXml(callback)}" recordingStatusCallbackMethod="POST"/><Hangup/></Response>`;
}

export async function createOutboundVoiceCall(input:{businessId:string;customerId:string;to:string;employeeId:string;origin:string}){
 await requireBusinessTwilioEnabled(input.businessId,"voice_calling");
 const sender=await resolveTenantOutboundSender(input.businessId);if(!sender.configured||!sender.accountSid||!sender.username||!sender.password||!sender.from)throw new Error("A live business Twilio number is required before placing a call.");
 const db=getSupabaseAdmin();if(!db)throw new Error("Voice storage is unavailable.");
 const {data:staff}=await db.from("voice_call_staff").select("phone_e164").eq("business_id",input.businessId).eq("employee_id",input.employeeId).eq("enabled",true).maybeSingle();
 if(!staff?.phone_e164)throw new Error("Your staff phone is not enabled for calling.");
 const voiceUrl=`${input.origin.replace(/\/$/,"")}/api/twilio/voice/outbound?business=${encodeURIComponent(input.businessId)}&customer=${encodeURIComponent(input.customerId)}&to=${encodeURIComponent(input.to)}&from=${encodeURIComponent(sender.from)}`;
 const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sender.accountSid}/Calls.json`,{method:"POST",headers:{Authorization:`Basic ${Buffer.from(`${sender.username}:${sender.password}`).toString("base64")}`,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({To:staff.phone_e164,From:sender.from,Url:voiceUrl,Method:"POST",StatusCallback:`${input.origin.replace(/\/$/,"")}/api/twilio/voice/status`,StatusCallbackEvent:"initiated ringing answered completed"})});
 const result=await response.json().catch(()=>({})) as {sid?:string;message?:string};if(!response.ok||!result.sid)throw new Error(result.message||"Twilio could not start the call.");
 await db.from("voice_calls").upsert({business_id:input.businessId,customer_id:input.customerId,twilio_call_sid:result.sid,direction:"outbound",status:"initiated",from_number:sender.from,to_number:input.to,metadata:{staff_employee_id:input.employeeId}},{onConflict:"twilio_call_sid"});
 return result.sid;
}
