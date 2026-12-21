import test from "node:test";
import assert from "node:assert/strict";
import {executeSmsSubmission,TenantSmsError} from "../lib/twilio/smsSubmission.ts";
import type {SmsReceipt} from "../lib/twilio/smsSendReceipts.ts";
import {shouldAdvanceMessageStatus,calculateMessagingPeriod} from "../lib/twilio/usageMath.ts";

const receipt:SmsReceipt={id:"receipt",business_id:"tenant",account_sid:"account",source_type:"manual_reply",source_id:"request",recipient:"+16025550123",body:"hello",customer_id:null,attachment_ids:["a","b"],customer_facing:true,message_sid:null,state:"reserved",created_at:"2026-12-21T00:00:00Z",payload_hash:"hash"};
function fixture(){
 const calls:string[]=[];
 const deps={
  submit:async()=>{calls.push("submit");return {status:201,ok:true,message:{sid:"SM123"}};},
  bind:async()=>{calls.push("bind");},
  persist:async()=>{calls.push("persist");},
  mark:async()=>{calls.push("mark");},
  report:()=>{calls.push("report");}
 };
 return {calls,deps};
}
test("a successful submission binds the SID before persisting history",async()=>{
 const {calls,deps}=fixture();
 assert.deepEqual(await executeSmsSubmission({receipt,claimed:true},deps),{sid:"SM123"});
 assert.deepEqual(calls,["submit","bind","persist"]);
});
test("a failed post-acceptance write remains accepted and never submits twice",async()=>{
 for(const stage of ["bind","persist"] as const){
  const {calls,deps}=fixture();
  deps[stage]=async()=>{calls.push(stage);throw new Error("database offline");};
  const result=await executeSmsSubmission({receipt,claimed:true},deps);
  assert.equal(result.sid,"SM123");assert.match(result.persistenceWarning??"",/Twilio accepted.*Do not resend/);
  assert.match(result.persistenceWarning??"",stage==="bind"?/acceptance confirmation/:/internal records/);
  assert.ok(calls.includes("report"));
  const replay=await executeSmsSubmission({receipt:{...receipt,message_sid:"SM123",state:"pending"},claimed:false},deps);
  assert.equal(replay.sid,"SM123");assert.match(replay.persistenceWarning??"",/Do not resend/);
  assert.equal(calls.filter(c=>c==="submit").length,1);
 }
});
test("an unresolved reservation and an uncertain provider outcome cannot resend",async()=>{
 const {calls,deps}=fixture();
 deps.submit=async()=>{calls.push("submit");throw new Error("timeout");};
 await assert.rejects(executeSmsSubmission({receipt,claimed:true},deps),e=>e instanceof TenantSmsError&&e.code==="SEND_UNCERTAIN");
 await assert.rejects(executeSmsSubmission({receipt,claimed:false},deps),e=>e instanceof TenantSmsError&&e.code==="SEND_UNCERTAIN");
 assert.equal(calls.filter(c=>c==="submit").length,1);
});
test("provider rejection is distinct from an accounting failure",async()=>{
 const {calls,deps}=fixture();
 deps.submit=async()=>({status:400,ok:false,message:{sid:"",message:"Rejected"}});
 await assert.rejects(executeSmsSubmission({receipt,claimed:true},deps),e=>e instanceof TenantSmsError&&!e.messageSid&&e.code==="400");
 assert.deepEqual(calls,["mark"]);
});
test("callback races cannot regress delivered status and duplicate ledger entries must not be counted",()=>{
 assert.equal(shouldAdvanceMessageStatus("delivered","queued"),false);
 assert.equal(shouldAdvanceMessageStatus("failed","sent"),false);
 assert.equal(shouldAdvanceMessageStatus("sent","delivered"),true);
 const rows=[{direction:"outbound-api",channel:"sms",num_segments:2,usage_finalized_at:"now",twilio_price:-0.02,twilio_price_unit:"USD"}];
 assert.equal(calculateMessagingPeriod(rows,1).overageUnits,1);
});
