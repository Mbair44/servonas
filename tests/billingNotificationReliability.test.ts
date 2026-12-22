import test from "node:test";
import assert from "node:assert/strict";
import {processBillingNotifications} from "../lib/pricing/billingNotifications";

const env={SERVONAS_BILLING_NOTIFICATIONS_ENABLED:"true",SERVONAS_BILLING_NOTIFICATION_MODE:"test",
 SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT:"test@example.com",SERVONAS_BILLING_NOTIFICATIONS_SINCE:"2026-12-01T00:00:00Z",
 RESEND_API_KEY:"synthetic",EMAIL_FROM:"sender@example.com"};

test("obsolete claims do not send and failed delivery remains retryable",async()=>{
 const calls:Array<{name:string;args:any}>=[];
 const db={rpc:async(name:string,args:any)=>{
  calls.push({name,args});
  if(name==="p0_claim_billing_notices")return {data:[
   {id:"obsolete",token:"a",kind:"trial_ending",audience:"customer"},
   {id:"retry",token:"b",kind:"payment_succeeded",audience:"customer"}]};
  if(name==="p0_prepare_billing_notice")return {data:args.p_id!=="obsolete"};
  return {data:null};
 }};
 let sends=0;
 const send=async()=>{sends++;return {ok:false};};
 assert.deepEqual(await processBillingNotifications(db as any,env,send as any),{sent:0,failed:1,disabled:false});
 assert.equal(sends,1);
 assert.deepEqual(calls.filter(c=>c.name==="p0_complete_billing_notice").map(c=>c.args),[
  {p_id:"retry",p_token:"b",p_message_id:null}]);
});

test("provider acceptance without an ID is not recorded as delivered",async()=>{
 let result:any;
 const db={rpc:async(name:string,args:any)=>{
  if(name==="p0_claim_billing_notices")return {data:[{id:"one",token:"t",kind:"trial_started",audience:"customer"}]};
  if(name==="p0_prepare_billing_notice")return {data:true};
  if(name==="p0_complete_billing_notice")result=args;
  return {data:null};
 }};
 const send=async()=>({ok:true,json:async()=>({})});
 assert.equal((await processBillingNotifications(db as any,env,send as any)).failed,1);
 assert.equal(result.p_message_id,null);
});
