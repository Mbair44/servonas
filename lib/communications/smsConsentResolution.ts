import {normalizePhone} from "../customerMessages/model.ts";

type Db = {from: (table: string) => any};
type Profile = {id:string; phone:string|null; secondary_phone:string|null; phone_normalized:string|null; sms_consent_status:string|null; sms_opted_out_at:string|null; is_deleted:boolean; merged_into_customer_id:string|null};
type Ledger = {customer_id:string|null; status:string; evidence:unknown};
export type SmsConsentDecision = {allowed:boolean; customerId?:string; reason:"express"|"invalid_phone"|"opted_out"|"missing_consent"|"customer_mismatch"|"marketing_consent_missing"};

const validPhone = (value:string) => /^\+[1-9]\d{7,14}$/.test(value);
const profilePhones = (profile:Profile) => [profile.phone,profile.secondary_phone,profile.phone_normalized]
 .filter((value):value is string=>Boolean(value)).map(normalizePhone);

/** Resolve only within the tenant. Follow explicit merge links, with cycle and
 * depth protection. A shared number never transfers consent to another profile. */
async function canonicalProfile(db:Db,businessId:string,id:string):Promise<Profile|null>{
 const seen=new Set<string>();
 for(let depth=0;depth<12;depth++){
  if(seen.has(id))return null;
  seen.add(id);
  const {data,error}=await db.from("customers")
   .select("id,phone,secondary_phone,phone_normalized,sms_consent_status,sms_opted_out_at,is_deleted,merged_into_customer_id")
   .eq("business_id",businessId).eq("id",id).maybeSingle();
  if(error)throw new Error("SMS consent could not be verified.");
  if(!data)return null;
  const profile=data as Profile;
  if(profile.merged_into_customer_id){id=profile.merged_into_customer_id;continue;}
  return profile.is_deleted?null:profile;
 }
 return null;
}

export async function resolveSmsConsent(db:Db,input:{businessId:string;phone:string;customerId?:string;bookingId?:string;purpose?:"transactional"|"marketing"}):Promise<SmsConsentDecision>{
 const phone=normalizePhone(input.phone);
 if(!validPhone(phone))return {allowed:false,reason:"invalid_phone"};
 const [{data:ledger,error:ledgerError},{data:channels,error:channelError}]=await Promise.all([
  db.from("customer_sms_consents").select("customer_id,status,evidence").eq("business_id",input.businessId).eq("phone_e164",phone).maybeSingle(),
  db.from("customer_contact_channels").select("consent_status").eq("business_id",input.businessId).eq("channel_type","phone").eq("normalized_value",phone).eq("is_active",true)
 ]);
 if(ledgerError||channelError)throw new Error("SMS consent could not be verified.");
 const rows=(channels??[]) as {consent_status:string}[];
 const consent=ledger as Ledger|null;
 if(consent?.status==="opted_out"||rows.some(row=>["opted_out","unsubscribed"].includes(row.consent_status)))
  return {allowed:false,reason:"opted_out"};
 if(consent?.status!=="express"||!consent.customer_id)return {allowed:false,reason:"missing_consent"};
 const owner=await canonicalProfile(db,input.businessId,consent.customer_id);
 const target=input.customerId?await canonicalProfile(db,input.businessId,input.customerId):owner;
 if(!owner||!target)return {allowed:false,reason:"customer_mismatch"};
 if(owner.sms_consent_status==="opted_out"||owner.sms_opted_out_at||
    target.sms_consent_status==="opted_out"||target.sms_opted_out_at)return {allowed:false,reason:"opted_out"};
 const sameOwner=owner.id===target.id&&profilePhones(owner).includes(phone);
 if(!sameOwner){
  // A duplicate phone profile cannot transfer general consent. A separately
  // recorded, explicit booking opt-in permits this booking's transactional SMS.
  if(!input.bookingId||input.purpose==="marketing"||!profilePhones(target).includes(phone))
   return {allowed:false,reason:"customer_mismatch"};
  const {data:booking,error}=await db.from("bookings")
   .select("customer_id,sms_consent,sms_consent_source,sms_consent_recorded_at")
   .eq("business_id",input.businessId).eq("id",input.bookingId).maybeSingle();
  if(error||!booking?.sms_consent||!booking.sms_consent_source||
     !Number.isFinite(Date.parse(booking.sms_consent_recorded_at??"")))return {allowed:false,reason:"missing_consent"};
  const bookingOwner=await canonicalProfile(db,input.businessId,booking.customer_id);
  if(!bookingOwner||bookingOwner.id!==target.id)return {allowed:false,reason:"customer_mismatch"};
 }
 // A general SMS opt-in, including START or an inbound message, is insufficient
 // for marketing. Require separately recorded purpose-specific evidence.
 const evidence=consent.evidence&&typeof consent.evidence==="object"?consent.evidence as Record<string,unknown>:{};
 if(input.purpose==="marketing"&&!(evidence.marketing_consent===true&&typeof evidence.marketing_disclosure==="string"&&evidence.marketing_disclosure.trim()&&typeof evidence.marketing_consented_at==="string"&&Number.isFinite(Date.parse(evidence.marketing_consented_at))))
  return {allowed:false,reason:"marketing_consent_missing"};
 return {allowed:true,reason:"express",customerId:target.id};
}
