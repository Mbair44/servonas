import assert from "node:assert/strict";
import test from "node:test";
import {resolveSmsConsent} from "../lib/communications/smsConsentResolution.ts";
import {SmsPreflightError,executeSmsSubmission} from "../lib/twilio/smsSubmission.ts";

const phone="+14802723645";
const profile=(id="customer",business_id="tenant",extra={})=>({id,business_id,phone,phone_normalized:phone,secondary_phone:null,sms_consent_status:"express",sms_opted_out_at:null,is_deleted:false,merged_into_customer_id:null,...extra});
const ledger=(extra={})=>({business_id:"tenant",customer_id:"customer",phone_e164:phone,status:"express",evidence:{},...extra});
function fixture(options:{customers?:any[];ledger?:any[];channels?:any[];bookings?:any[];errorTable?:string}={}){
 const tables:Record<string,any[]>={customers:options.customers??[profile()],customer_sms_consents:options.ledger??[ledger()],customer_contact_channels:options.channels??[],bookings:options.bookings??[]};
 return {from(table:string){
  const filters:[string,unknown][]=[];
  const query={select(){return query;},eq(key:string,value:unknown){filters.push([key,value]);return query;},
   async maybeSingle(){const rows=tables[table].filter(row=>filters.every(([key,value])=>row[key]===value));return {data:rows[0]??null,error:options.errorTable===table||rows.length>1?{message:"lookup failed"}:null};},
   then(resolve:(value:unknown)=>unknown){const rows=tables[table].filter(row=>filters.every(([key,value])=>row[key]===value));return Promise.resolve({data:rows,error:options.errorTable===table?{message:"lookup failed"}:null}).then(resolve);}
  };return query;
 }};
}
const input={businessId:"tenant",phone,customerId:"customer"};
test("transactional inbox and booking resolve the same exact ledger without a contact channel",async()=>{
 for(const customerId of ["customer",undefined]){
  const result=await resolveSmsConsent(fixture(),{...input,phone:"(480) 272-3645",customerId});
  assert.equal(result.allowed,true);assert.equal(result.customerId,"customer");
 }
});
test("STOP on any exact channel, profile or ledger blocks",async()=>{
 for(const options of [
  {ledger:[ledger({status:"opted_out"})]},
  {customers:[profile("customer","tenant",{sms_opted_out_at:"2026-12-01"})]},
  {channels:[{business_id:"tenant",channel_type:"phone",normalized_value:phone,is_active:true,consent_status:"opted_out"}]}
 ])assert.equal((await resolveSmsConsent(fixture(options),input)).reason,"opted_out");
});
test("missing or inbound-only consent never permits sends",async()=>{
 for(const rows of [[],[ledger({status:"inbound_contact"})]])
  assert.equal((await resolveSmsConsent(fixture({ledger:rows}),input)).allowed,false);
});
test("consent cannot cross tenants or unrelated duplicate customers",async()=>{
 assert.equal((await resolveSmsConsent(fixture({ledger:[ledger({business_id:"other"})]}),input)).allowed,false);
 const duplicate=fixture({customers:[profile(),profile("unrelated")]});
 assert.equal((await resolveSmsConsent(duplicate,{...input,customerId:"unrelated"})).reason,"customer_mismatch");
 const foreign=fixture({customers:[profile("customer","other")]});
 assert.equal((await resolveSmsConsent(foreign,input)).allowed,false);
});
test("explicit merge links resolve to the same canonical customer, cycles fail closed",async()=>{
 const merged=profile("old","tenant",{is_deleted:true,merged_into_customer_id:"customer"});
 const db=fixture({customers:[profile(),merged],ledger:[ledger({customer_id:"old"})]});
 assert.equal((await resolveSmsConsent(db,input)).customerId,"customer");
 const cycle=fixture({customers:[profile("customer","tenant",{merged_into_customer_id:"old"}),merged]});
 assert.equal((await resolveSmsConsent(cycle,input)).allowed,false);
});
test("a changed phone cannot inherit prior consent",async()=>{
 const db=fixture({customers:[profile("customer","tenant",{phone:"+14805550123",phone_normalized:"+14805550123"})]});
 assert.equal((await resolveSmsConsent(db,input)).reason,"customer_mismatch");
});
test("marketing requires separate explicit evidence and never infers it from inbound",async()=>{
 for(const evidence of [{},{source:"inbound_sms"},{marketing_consent:true}]){
  assert.equal((await resolveSmsConsent(fixture({ledger:[ledger({evidence})]}),{...input,purpose:"marketing"})).reason,"marketing_consent_missing");
 }
 const evidence={marketing_consent:true,marketing_disclosure:"I agree to marketing texts",marketing_consented_at:"2026-12-01T12:00:00Z"};
 assert.equal((await resolveSmsConsent(fixture({ledger:[ledger({evidence})]}),{...input,purpose:"marketing"})).allowed,true);
});
test("database errors fail closed",async()=>{
 await assert.rejects(resolveSmsConsent(fixture({errorTable:"customer_sms_consents"}),input));
 await assert.rejects(resolveSmsConsent(fixture({errorTable:"customer_contact_channels"}),input));
});
test("uncertain or previously claimed requests never submit again",async()=>{
 let submissions=0;
 const deps={submit:async()=>{submissions++;throw new Error("network");},bind:async()=>{},persist:async()=>{},mark:async()=>{},report:()=>{}};
 const receipt={id:"r",message_sid:null,state:"pending"} as any;
 await assert.rejects(executeSmsSubmission({receipt,claimed:false},deps),/uncertain/);
 assert.equal(submissions,0);
 await assert.rejects(executeSmsSubmission({receipt,claimed:true},deps),/uncertain/);
 assert.equal(submissions,1);
 assert.ok(new SmsPreflightError("denied","CONSENT_REQUIRED"));
});

test("a duplicate phone needs explicit consent for this booking and never transfers marketing consent",async()=>{
 const options={customers:[profile(),profile("duplicate")],ledger:[ledger({customer_id:"duplicate"})],
  bookings:[{id:"booking",business_id:"tenant",customer_id:"customer",sms_consent:true,
   sms_consent_source:"staff_booking",sms_consent_recorded_at:"2026-12-27T23:58:46Z"}]};
 assert.equal((await resolveSmsConsent(fixture(options),{...input,bookingId:"booking"})).allowed,true);
 assert.equal((await resolveSmsConsent(fixture(options),input)).allowed,false);
 assert.equal((await resolveSmsConsent(fixture(options),{...input,bookingId:"booking",purpose:"marketing"})).allowed,false);
 options.bookings[0].sms_consent=false;
 assert.equal((await resolveSmsConsent(fixture(options),{...input,bookingId:"booking"})).allowed,false);
 options.bookings[0].sms_consent=true;
 options.ledger[0].status="opted_out";
 assert.equal((await resolveSmsConsent(fixture(options),{...input,bookingId:"booking"})).reason,"opted_out");
});
