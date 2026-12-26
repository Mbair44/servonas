import test from "node:test";
import assert from "node:assert/strict";
import {deliverFailure,failureDescription,formatFailurePush,formatFailureSms,type FailureContext} from "../lib/paymentFailure/delivery";
import {resolveSmsConsent} from "../lib/communications/smsConsentResolution";
import {parseBookingNotification} from "../packages/shared/src/bookingNotification";

const id="00000000-0000-0000-0000-000000000001";
const context:FailureContext={businessId:id,bookingId:id,jobId:id,bookingNumber:139,customerId:id,
 customerFirstName:"Alex",balanceCents:9250,businessName:"Synthetic Rental",declineCode:"insufficient_funds",
 errorCode:"card_declined",token:"ExpoPushToken[synthetic]",privacy:false};
function deps(allowed=true){
 const calls={sms:0,push:0,consent:0};
 return {calls,consent:async()=>{calls.consent++;return {allowed,reason:allowed?"express":"marketing_consent_missing"};},
  sms:async()=>{calls.sms++;return {sid:"synthetic"};},
  push:async()=>{calls.push++;return {kind:"accepted" as const,ticketId:"synthetic"};}};
}
test("recovery SMS uses current amount and secure link without decline details",()=>{
 const body=formatFailureSms(context,"https://example.test/manage-booking/synthetic");
 assert.match(body,/\$92\.50/);assert.match(body,/manage-booking/);
 assert.doesNotMatch(body,/insufficient|card_declined/i);
 assert.equal(failureDescription({declineCode:null,errorCode:"card_declined"}),"Payment declined");
});
test("missing consent, opt-out, unavailable consent and resolved incidents never submit",async()=>{
 const d=deps(false);
 assert.equal((await deliverFailure("sms",context,id,d)).status,"suppressed");
 assert.equal(d.calls.sms,0);
 const opt={...d,consent:async()=>({allowed:false,reason:"opted_out"})};
 assert.equal((await deliverFailure("sms",context,id,opt)).outcome,"opted_out");
 assert.equal((await deliverFailure("sms",context,id,{...d,consent:async()=>{throw Error();}})).outcome,"consent_unavailable");
 assert.equal((await deliverFailure("push",null,id,d)).status,"suppressed");
 assert.equal((await deliverFailure("sms",{...context,balanceCents:0},id,d)).status,"suppressed");
 assert.equal(d.calls.sms+d.calls.push,0);
});
test("authorized submissions record provider acceptance; ambiguous responses are never retried",async()=>{
 const d=deps();
 assert.equal((await deliverFailure("sms",context,id,d)).status,"accepted");
 assert.equal((await deliverFailure("push",context,id,d)).status,"accepted");
 const failing={...d,sms:async()=>{d.calls.sms++;throw Error("timeout");}};
 assert.equal((await deliverFailure("sms",context,id,failing)).status,"uncertain");
 assert.equal(d.calls.sms,2);
 assert.equal((await deliverFailure("push",context,id,{...d,push:async()=>({kind:"uncertain",reason:"timeout"})})).status,"uncertain");
});
test("push navigation is validated and privacy mode omits financial details",()=>{
 const p=formatFailurePush(context);
 assert.match(p.body,/92\.50/);assert.match(p.body,/Insufficient funds/);
 assert.equal(parseBookingNotification(p.data)?.bookingId,id);
 assert.equal(parseBookingNotification({...p.data,bookingId:"../other"}),null);
 assert.doesNotMatch(formatFailurePush({...context,privacy:true}).body,/92\.50|Insufficient/);
});
function consentDb(status:string,evidence:unknown,profileStatus="express"){
 const profile={id,phone:"+16025550123",phone_normalized:"+16025550123",secondary_phone:null,
  sms_consent_status:profileStatus,sms_opted_out_at:null,is_deleted:false,merged_into_customer_id:null};
 return {from(table:string){
  const result=table==="customer_sms_consents"?{data:{customer_id:id,status,evidence},error:null}:
   table==="customers"?{data:profile,error:null}:{data:[],error:null};
  const chain:any={select:()=>chain,eq:()=>chain,maybeSingle:async()=>result,
   then:(resolve:any,reject:any)=>Promise.resolve(result).then(resolve,reject)};
  return chain;
 }};
}
test("marketing consent requires purpose-specific evidence and honors opt-outs",async()=>{
 const input={businessId:id,customerId:id,phone:"+16025550123",purpose:"marketing" as const};
 assert.equal((await resolveSmsConsent(consentDb("express",{}),input)).allowed,false);
 const evidence={marketing_consent:true,marketing_disclosure:"Synthetic disclosure",marketing_consented_at:"2026-12-01T00:00:00Z"};
 assert.equal((await resolveSmsConsent(consentDb("express",evidence),input)).allowed,true);
 assert.equal((await resolveSmsConsent(consentDb("opted_out",evidence),input)).reason,"opted_out");
 assert.equal((await resolveSmsConsent(consentDb("express",evidence,"opted_out"),input)).reason,"opted_out");
});
