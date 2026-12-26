import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import {classifyAutomaticPaymentIntent,verifyAutomaticFailure} from "../lib/financial/automaticPaymentOutcome";

const base={id:"pi_test",amount:9250,currency:"usd",status:"requires_payment_method",
 metadata:{business_id:"business",payment_id:"payment",servonas_kind:"rental_completion_autopay"},
 last_payment_error:{type:"card_error",code:"card_declined",decline_code:"insufficient_funds",
 network_decline_code:"51",message:"Your card has insufficient funds."}};
const classify=(status:string,error:any)=>classifyAutomaticPaymentIntent({status,last_payment_error:error} as any);
function provider(intent:any,options:{retrieveFails?:boolean;cancelFails?:boolean}={}){
 const calls:any[]=[];
 const stripe={paymentIntents:{
  async retrieve(id:string,params:any,opts:any){calls.push(["retrieve",id,opts]);if(options.retrieveFails)throw Error("unavailable");return intent;},
  async cancel(id:string,params:any,opts:any){calls.push(["cancel",id,opts]);if(options.cancelFails)throw Error("race");return {...intent,status:"canceled",last_payment_error:null};},
 }} as unknown as Stripe;
 return {stripe,calls};
}
const input={accountId:"acct_test",businessId:"business",paymentId:"payment",intentId:"pi_test",amountCents:9250,currency:"USD"};
test("classifies real decline evidence without inventing a specific reason",()=>{
 assert.equal(classify(base.status,base.last_payment_error).reason,"insufficient_funds");
 assert.equal(classify(base.status,{...base.last_payment_error,decline_code:"expired_card"}).reason,"expired_card");
 assert.equal(classify(base.status,{type:"invalid_request_error",code:"payment_method_invalid"}).reason,"invalid_payment_method");
 assert.equal(classify(base.status,{type:"card_error",code:"card_declined"}).reason,"declined");
 assert.equal(classify(base.status,null).kind,"unknown");
 assert.equal(classify("requires_action",base.last_payment_error).kind,"authentication");
 assert.equal(classify("processing",null).kind,"processing");
 assert.equal(classify("canceled",null).kind,"canceled");
 assert.equal(classify("succeeded",null).kind,"succeeded");
});
test("retires only verified owned declined intent and preserves pre-cancel evidence",async()=>{
 const {stripe,calls}=provider(base);
 const result=await verifyAutomaticFailure({stripe,...input});
 assert.equal(result.retired,true);
 assert.equal(result.classification.evidence.networkDeclineCode,"51");
 assert.equal(calls[0][2].stripeAccount,"acct_test");
 assert.equal(calls[1][2].stripeAccount,"acct_test");
 assert.equal(calls.length,2);
});
test("unknown, processing, authentication and later success retain protection",async()=>{
 for(const status of ["requires_action","processing","succeeded","requires_confirmation"]){
  const {stripe,calls}=provider({...base,status,last_payment_error:null});
  assert.equal((await verifyAutomaticFailure({stripe,...input})).retired,false);
  assert.equal(calls.length,1);
 }
});
test("missing evidence, account errors, mismatches and cancellation races fail closed",async()=>{
 for(const fixture of [
  provider(base,{retrieveFails:true}),provider(base,{cancelFails:true}),
  provider({...base,metadata:{...base.metadata,business_id:"other"}}),
  provider({...base,amount:100}),provider({...base,id:"pi_other"}),
 ]){
  await assert.rejects(()=>verifyAutomaticFailure({stripe:fixture.stripe,...input}));
 }
 const {stripe,calls}=provider({...base,last_payment_error:null});
 assert.equal((await verifyAutomaticFailure({stripe,...input})).retired,false);
 assert.equal(calls.length,1);
});

import {currentInvoiceIntentStatus} from "../lib/financial/stripeInvoiceEventStatus";
import {reconcileAutomaticFailure} from "../lib/financial/reconcileAutomaticFailure";
test("late failure events use current provider state and preserve confirmable intents",()=>{
 assert.equal(currentInvoiceIntentStatus({status:"succeeded"}),"succeeded");
 assert.equal(currentInvoiceIntentStatus({status:"requires_payment_method"}),"processing");
 assert.equal(currentInvoiceIntentStatus({status:"requires_action"}),"requires_action");
 assert.equal(currentInvoiceIntentStatus({status:"canceled"}),"canceled");
});
test("evidence is staged before cancellation and committed only after verification",async()=>{
 const {stripe,calls}=provider(base);
 const rpcCalls:any[]=[];
 const db={async rpc(name:string,args:Record<string,unknown>){
  rpcCalls.push([name,args,calls.length]);return {data:true,error:null};
 }};
 assert.equal(await reconcileAutomaticFailure(db,{stripe,...input,occurredAt:null}),true);
 assert.equal(rpcCalls[0][0],"record_automatic_decline_evidence");
 assert.equal(rpcCalls[0][2],1);
 assert.equal(rpcCalls[1][0],"reconcile_retired_automatic_payment");
 assert.equal(rpcCalls[1][2],2);
 assert.equal(rpcCalls[0][1].p_network,"51");
});
test("failure to preserve evidence prevents retirement and lock release",async()=>{
 const {stripe,calls}=provider(base);
 const db={async rpc(){return {data:false,error:null};}};
 await assert.rejects(()=>reconcileAutomaticFailure(db,{stripe,...input,occurredAt:null}));
 assert.equal(calls.length,1);
});

test("uncertain provider outcomes never reconcile or release a lock",async()=>{
 for(const status of ["requires_action","processing","requires_confirmation","succeeded"]){
  const {stripe,calls}=provider({...base,status,last_payment_error:null});
  let writes=0;
  const db={async rpc(){writes++;return {data:true,error:null};}};
  assert.equal(await reconcileAutomaticFailure(db,{stripe,...input,occurredAt:null}),false);
  assert.equal(writes,0);
  assert.equal(calls.length,1);
 }
});

test("a timeout followed by provider success never retires or records a decline",async()=>{
 let reads=0,cancels=0,writes=0;
 const stripe={paymentIntents:{
  async retrieve(){if(++reads===1)throw Error("timeout");return {...base,status:"succeeded",last_payment_error:null};},
  async cancel(){cancels++;throw Error("unexpected cancellation");}
 }} as unknown as Stripe;
 const db={async rpc(){writes++;return {data:true,error:null};}};
 await assert.rejects(()=>reconcileAutomaticFailure(db,{stripe,...input,occurredAt:null}));
 assert.equal(await reconcileAutomaticFailure(db,{stripe,...input,occurredAt:null}),false);
 assert.equal(cancels,0);assert.equal(writes,0);
});
