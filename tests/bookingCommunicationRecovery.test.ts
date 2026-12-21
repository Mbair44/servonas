import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {planBookingCommunicationRecovery} from "../lib/communications/bookingRecoveryPlan";

const base={status:"confirmed",amountPaid:10424,paidAt:"2026-12-21T05:48:13Z",smsConsent:true,
 phone:"+15555550123",customerConsent:"express" as const,ledgerConsent:"express" as const,events:[]};

test("paid confirmed bookings plan only missing communications",()=>{
 assert.deepEqual(planBookingCommunicationRecovery(base).map(item=>item.kind),["customer_email","business_email","receipt","sms"]);
 assert.ok(planBookingCommunicationRecovery(base).every(item=>item.eligible));
 const plan=planBookingCommunicationRecovery({...base,events:[
  {channel:"email",template_key:"booking_confirmation",status:"queued",provider_message_id:null},
  {channel:"email",template_key:"payment_receipt",status:"failed",provider_message_id:null},
  {channel:"sms",template_key:"booking_confirmation",status:"sent",provider_message_id:"provider-id"},
 ]});
 assert.deepEqual(plan.filter(item=>item.eligible).map(item=>item.kind),["business_email"]);
 assert.equal(plan[2].reason,"existing_event_review_required");
});
test("recovery requires confirmed payment and current explicit SMS consent",()=>{
 assert.ok(planBookingCommunicationRecovery({...base,status:"cancelled"}).every(item=>!item.eligible));
 assert.ok(planBookingCommunicationRecovery({...base,amountPaid:0}).every(item=>!item.eligible));
 for(const override of [{smsConsent:false},{customerConsent:"opted_out" as const},{ledgerConsent:"unknown" as const},{phone:null}]){
  assert.equal(planBookingCommunicationRecovery({...base,...override}).find(item=>item.kind==="sms")?.eligible,false);
 }
});
test("booking business embeds specify the direct foreign key",()=>{
 const files=["lib/communications/rentalBookingEmailService.ts","lib/communications/bookingPaymentReceiptEmailService.ts",
 "lib/communications/rentalBookingConfirmationSms.ts","lib/communications/smartUpsellEmailService.ts",
 "lib/communications/rentalLifecycleSms.ts","lib/smartUpsellSms.ts","components/StripeCheckoutSuccess.tsx",
 "app/receipt/[token]/page.tsx","lib/communications/rentalPaymentRequest.ts"];
 for(const file of files){
  const source=readFileSync(new URL("../"+file,import.meta.url),"utf8");
  assert.match(source,/businesses!bookings_business_id_fkey\(/,file);
  assert.doesNotMatch(source,/\bbusinesses\(/,file);
 }
 const emails=readFileSync(new URL("../lib/communications/rentalBookingEmailService.ts",import.meta.url),"utf8");
 assert.equal((emails.match(/businesses!bookings_business_id_fkey\(/g)??[]).length,2);
});
test("reconciliation uses the booking's direct job relationship",()=>{
 const source=readFileSync(new URL("../app/app/[businessSlug]/financials/reconciliation/page.tsx",import.meta.url),"utf8");
 assert.match(source,/jobs!bookings_job_id_fkey\(status,starts_at\)/);
});

test("email claims never retry an uncertain delivery and guard stub promotion",async()=>{
 const {claimBookingEmailEvent}=await import("../lib/communications/claimBookingEmailEvent");
 const updates:Array<[string,unknown]>=[];
 const query={
  eq:(column:string,value:unknown)=>{updates.push([column,value]);return query;},
  is:(column:string,value:unknown)=>{updates.push([column,value]);return query;},
  select:()=>query,maybeSingle:async()=>({data:{id:"event"},error:null}),
  single:async()=>({data:null,error:{code:"23505"}}),
  update:()=>query,insert:()=>query,
 };
 const db={from:()=>query} as unknown as Parameters<typeof claimBookingEmailEvent>[0];
 for(const status of ["queued","failed","sent"]){
  const result=await claimBookingEmailEvent(db,{id:"event",status},{status:"queued"});
  assert.equal(result.error?.code,"DELIVERY_REVIEW_REQUIRED");
 }
 assert.equal(updates.length,0);
 await claimBookingEmailEvent(db,{id:"event",status:"stubbed"},{status:"queued"});
 assert.deepEqual(updates,[["id","event"],["status","stubbed"],["provider_message_id",null]]);
 assert.equal((await claimBookingEmailEvent(db,null,{status:"queued"})).error?.code,"23505");
});
