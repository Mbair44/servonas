type Db={from:(table:string)=>any};
export class ExactChannelConsentError extends Error {readonly code:string;constructor(code:string){super("Customer contact consent could not be checked.");this.name="ExactChannelConsentError";this.code=code;}}
/** Consent is bound to the actual address or number. Any opt-out wins. */
export async function exactChannelConsent(db:Db,input:{businessId:string;channel:"email"|"phone";value:string}){
 const normalized=input.channel==="email"?input.value.trim().toLowerCase():input.value.trim();if(!normalized)return "unknown";
 const {data,error}=await db.from("customer_contact_channels").select("consent_status").eq("business_id",input.businessId).eq("channel_type",input.channel).eq("normalized_value",normalized).eq("is_active",true);
 if(error)throw new ExactChannelConsentError(error.code==="42P01"||/customer_contact_channels|schema cache/i.test(error.message??"")?"consent_schema_unavailable":"consent_lookup_failed");
 const statuses:string[]=(data??[]).map((row:{consent_status?:unknown})=>String(row.consent_status??"unknown"));
 if(statuses.some(status=>status==="opted_out"||status==="unsubscribed"))return input.channel==="phone"?"opted_out":"unsubscribed";
 if(input.channel==="phone"){
  const {data:ledger,error:ledgerError}=await db.from("customer_sms_consents").select("status,source,provider_message_id,evidence").eq("business_id",input.businessId).eq("phone_e164",normalized).maybeSingle();
  if(ledgerError)throw new ExactChannelConsentError("consent_lookup_failed");
  if(ledger?.status==="opted_out")return "opted_out";
  const evidence=ledger?.evidence??{};
  const verified=(ledger?.source==="inbound_sms" && Boolean(ledger.provider_message_id) && ["START","UNSTOP","YES"].includes(String(evidence.keyword).toUpperCase())) ||
   (["web_booking","staff_booking"].includes(ledger?.source) && evidence.granted===true && Boolean(evidence.booking_id && evidence.disclosure && evidence.disclosure_version));
  const serviceBooking=ledger?.source==="web_service_booking" && evidence.granted===true &&
   Boolean(evidence.submission_id && evidence.job_id && evidence.disclosure && evidence.disclosure_version);
  if(ledger?.status==="express" && (verified||serviceBooking))return "express";
  return ledger?.status==="inbound_contact" && ["inbound_sms","missed_call"].includes(ledger.source)?"inbound_contact":"unknown";
 }
 return statuses.length && statuses.every(status=>status==="subscribed")?"subscribed":"unknown";
}
export async function canSendExactChannel(db:Db,input:{businessId:string;channel:"email"|"phone";value:string;purpose:"marketing"|"transactional"}){
 const status=await exactChannelConsent(db,input);
 if(input.channel==="phone"){
  if(input.purpose!=="marketing")return ["express","inbound_contact"].includes(status);
  if(status!=="express")return false;
  const {data:ledger,error}=await db.from("customer_sms_consents").select("status,evidence").eq("business_id",input.businessId).eq("phone_e164",input.value.trim()).maybeSingle();
  if(error)throw new ExactChannelConsentError("consent_lookup_failed");
  const evidence=ledger?.evidence??{};
  return ledger?.status==="express" && evidence.purpose==="marketing" && evidence.granted===true &&
   Boolean(evidence.disclosure && evidence.disclosure_version);
 }
 return input.purpose==="marketing"?status==="subscribed":status!=="unsubscribed";
}

/** Manual conversations require affirmative consent for the exact phone. */
export async function requireExpressCustomerMessageConsent(db:Db,businessId:string,phone:string){
 if(await exactChannelConsent(db,{businessId,channel:"phone",value:phone})!=="express")
  throw new Error("Explicit consent for this phone number is required before sending a customer message.");
}
