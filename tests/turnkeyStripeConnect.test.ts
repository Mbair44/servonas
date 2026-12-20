import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {paymentSetupStatus,prepareStripeAccount,assertStripeAccountOwner,stripeAccountDestination} from "../lib/turnkeyStripeConnect";
import {processStripeAccountEvent} from "../lib/stripeAccountWebhook";

const account=(id="acct_Alpha",business="a",extra={})=>({id,type:"express",metadata:{business_id:business},requirements:{},capabilities:{},...extra}) as unknown as Stripe.Account;
const cast=<T,>(x:unknown)=>x as T;
test("payment status distinguishes capabilities and requirements",()=>{
 const status=(x:Parameters<typeof paymentSetupStatus>[0])=>paymentSetupStatus(x).kind;
 assert.equal(status(null),"new");
 assert.equal(status({provider_account_id:"acct_A"}),"progress");
 assert.equal(status({provider_account_id:"acct_A",requirements_currently_due:["identity"]}),"required");
 assert.equal(status({provider_account_id:"acct_A",requirements_pending_verification:["identity"]}),"pending");
 assert.equal(status({provider_account_id:"acct_A",disabled_reason:"rejected"}),"restricted");
 assert.equal(status({provider_account_id:"acct_A",charges_enabled:true}),"payouts");
 assert.equal(status({provider_account_id:"acct_A",charges_enabled:true,payouts_enabled:true,capabilities:{card_payments:"active"}}),"ready");
 assert.notEqual(status({provider_account_id:"acct_A",charges_enabled:true,payouts_enabled:true,capabilities:{card_payments:"inactive"}}),"ready");
});
test("concurrent starts use one provider idempotency key and reuse the association",async()=>{
 let mapped:string|undefined;const keys:string[]=[];let creations=0;const ids=new Map<string,Stripe.Account>();
 const session=cast<SupabaseClient>({rpc:async()=>({data:mapped?{account_id:mapped}:{reservation_id:"r1",payload:{country:"US",email:"a@example.test",name:"Alpha"}}})});
 const admin=cast<SupabaseClient>({rpc:async(_name:string,args:{p_account:string})=>{mapped=args.p_account;return {error:null}},from:()=>({update:()=>({eq(){return this},then(resolve:(v:unknown)=>void){resolve({error:null})}})})});
 const stripe=cast<Stripe>({accounts:{
  create:async(_p:unknown,opts:{idempotencyKey:string})=>{keys.push(opts.idempotencyKey);if(!ids.has(opts.idempotencyKey)){creations++;ids.set(opts.idempotencyKey,account());}return ids.get(opts.idempotencyKey)},
  retrieve:async()=>account(),
 }});
 const results=await Promise.all([prepareStripeAccount(session,admin,stripe,"a"),prepareStripeAccount(session,admin,stripe,"a")]);
 assert.equal(creations,1);assert.equal(new Set(keys).size,1);assert.equal(results[0].id,results[1].id);
 await prepareStripeAccount(session,admin,stripe,"a");assert.equal(creations,1);
});
test("mismatched ownership and expired reservation fail closed",async()=>{
 assert.throws(()=>assertStripeAccountOwner(account("acct_B","b"),"a"));
 const denied=cast<SupabaseClient>({rpc:async()=>({error:{code:"55000"}})});
 await assert.rejects(()=>prepareStripeAccount(denied,denied,cast<Stripe>({}),"a"),/reconciliation/);
 const session=cast<SupabaseClient>({rpc:async()=>({data:{account_id:"acct_B"}})});
 const stripe=cast<Stripe>({accounts:{retrieve:async()=>account("acct_B","b")}});
 await assert.rejects(()=>prepareStripeAccount(session,denied,stripe,"a"),/ownership/);
});
test("fresh onboarding links and account views use provider links",async()=>{
 process.env.NEXT_PUBLIC_SITE_URL="https://example.test";
 let links=0;
 const stripe=cast<Stripe>({accountLinks:{create:async(p:{account:string;refresh_url:string;return_url:string})=>{
  assert.equal(p.account,"acct_Alpha");assert.match(p.refresh_url,/refresh\/alpha/);assert.match(p.return_url,/return\/alpha/);
  return {url:`https://connect.stripe.test/${++links}`};
 }},accounts:{createLoginLink:async()=>({url:"https://connect.stripe.test/login"})}});
 assert.notEqual(await stripeAccountDestination(account(),"alpha",stripe),await stripeAccountDestination(account(),"alpha",stripe));
 assert.match(await stripeAccountDestination(account(),"alpha",stripe,true),/login/);
});
test("webhook claims retry failures and fetches authoritative account state",async()=>{
 let claim="claimed",fail=true,updates=0;const statuses:string[]=[];
 const db=cast<SupabaseClient>({
  rpc:async()=>({data:claim,error:null}),
  from:(table:string)=>table==="payment_webhook_events"?{update:(v:{processing_status:string})=>{statuses.push(v.processing_status);return {eq(){return this},then(resolve:(v:unknown)=>void){resolve({error:null})}}}}:
   {select:()=>({eq(){return this},maybeSingle:async()=>({data:{business_id:"a"},error:null})}),update:()=>({eq(){return this},then(resolve:(v:unknown)=>void){updates++;resolve({error:null})}})}
 });
 const stripe=cast<Stripe>({accounts:{retrieve:async()=>{if(fail)throw new Error("offline");return account()}}});
 assert.equal(await processStripeAccountEvent(db,stripe,"evt","acct_Alpha","hash"),500);
 fail=false;assert.equal(await processStripeAccountEvent(db,stripe,"evt","acct_Alpha","hash"),200);
 claim="busy";assert.equal(await processStripeAccountEvent(db,stripe,"evt","acct_Alpha","hash"),503);
 claim="done";assert.equal(await processStripeAccountEvent(db,stripe,"evt","acct_Alpha","hash"),200);
 assert.deepEqual(statuses,["failed","processed"]);assert.equal(updates,1);
});
