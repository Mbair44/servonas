import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {processFeeIntentWebhook,isTerminalUnpaidCheckout} from "../lib/pricing/feeIntentWebhook.ts";

test("failed card retains reservation; successful retry and duplicate webhook capture once",async()=>{
 let state="reserved",captured=0,released=0;
 const db={from(table:string){return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:table==="platform_fee_reservations"?{business_id:"business",reserved_fee_cents:450}:{provider_account_id:"acct_1"},error:null};}};},async rpc(name:string,p:any){
  if(name==="release_platform_fee_reservation"){released++;state="released";}
  if(name==="finalize_platform_fee_reservation"){
   assert.equal(p.p_provider_application_fee_cents,450);
   assert.notEqual(state,"released");
   if(state==="reserved"){state="captured";captured++;}
  }
  return {data:true,error:null};
 }} as unknown as SupabaseClient;
 const stripe={paymentIntents:{async retrieve(){return {id:"pi_1",status:"succeeded",latest_charge:{id:"ch_1",application_fee:{id:"fee_1",amount:450}}};}}} as unknown as Stripe;
 const event=(type:string,id:string)=>({type,id,account:"acct_1",data:{object:{id:"pi_1",metadata:{servonas_fee_reservation_id:"res_1"}}}}) as unknown as Stripe.Event;
 await processFeeIntentWebhook(db,stripe,event("payment_intent.payment_failed","evt_fail"));
 assert.equal(state,"reserved");assert.equal(released,0);
 await processFeeIntentWebhook(db,stripe,event("payment_intent.succeeded","evt_success"));
 await processFeeIntentWebhook(db,stripe,event("payment_intent.succeeded","evt_duplicate"));
 assert.equal(captured,1);assert.equal(released,0);
});

test("only verified expired and unpaid Checkout permits fee release",()=>{
 const session=(status:string,payment_status:string,intent:unknown)=>({status,payment_status,payment_intent:intent}) as Stripe.Checkout.Session;
 assert.equal(isTerminalUnpaidCheckout(session("open","unpaid",{status:"requires_payment_method"})),false);
 for(const status of ["processing","succeeded","requires_action","requires_capture"])
  assert.equal(isTerminalUnpaidCheckout(session("expired","unpaid",{status})),false);
 assert.equal(isTerminalUnpaidCheckout(session("expired","paid",null)),false);
 assert.equal(isTerminalUnpaidCheckout(session("expired","unpaid",{status:"requires_payment_method"})),true);
 assert.equal(isTerminalUnpaidCheckout(session("expired","unpaid",null)),true);
});

test("canceled intent on a Checkout Session cannot release its reservation",async()=>{
 let calls=0;
 const db={async rpc(){calls++;return {data:true};}} as unknown as SupabaseClient;
 const stripe={paymentIntents:{async retrieve(){return {status:"canceled"};}},checkout:{sessions:{async list(){return {data:[{id:"cs_1"}],has_more:false};}}}} as unknown as Stripe;
 const event={type:"payment_intent.canceled",account:"acct",data:{object:{id:"pi",metadata:{servonas_fee_reservation_id:"res"}}}} as unknown as Stripe.Event;
 await processFeeIntentWebhook(db,stripe,event);assert.equal(calls,0);
});
