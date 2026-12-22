import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {openSubscriptionCheckout} from "../lib/pricing/servonasCheckout";
process.env.STRIPE_SERVONAS_BILLING_ACCOUNT_ID="acct_platform";
process.env.STRIPE_SERVONAS_BILLING_MODE="test";
const account={retrieve:async()=>({id:"acct_platform"})};
const validPrice={active:true,livemode:false,product:{active:true,livemode:false},currency:"usd",unit_amount:5000,recurring:{interval:"month",interval_count:1}};
const cast=<T,>(x:unknown)=>x as T;
const business={id:"a",name:"Alpha",email:"a@example.test"};
const payload={priceId:"price_growth",trialDays:30,source:"settings" as const,slug:"alpha",email:business.email,name:business.name};
function fixture(){
 let existing:{stripe_customer_id:string|null;stripe_subscription_id:string|null;stripe_checkout_session_id:string|null;status?:string}|null=null;
 let sessionStatus="open",attemptState="pending",sessionCreates=0,customerCreates=0;
 let sessionId:string|null=null;
 const sessions=new Map<string,unknown>(),customers=new Map<string,unknown>();
 const db=cast<SupabaseClient>({
  from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>table==="servonas_subscription_plan_prices"?{data:{plan_key:"growth"}}:{data:existing}}),
  rpc:async(name:string,args:Record<string,string>)=>{
   if(name==="p0_reserve_subscription_trial")return {data:true};
   if(name==="reserve_subscription_checkout")return {data:{attempt_id:"attempt",plan_key:"growth",payload,session_id:sessionId,state:attemptState}};
   if(name==="attach_subscription_checkout"){sessionId=args.p_session;attemptState="open";existing={stripe_customer_id:args.p_customer,stripe_subscription_id:null,stripe_checkout_session_id:sessionId};return {};}
   if(name==="expire_subscription_checkout"){attemptState="expired";return {data:true};}
   throw Error(name);
  }
 });
 const stripe=cast<Stripe>({accounts:account,subscriptions:{list:async()=>({data:[]})},prices:{retrieve:async()=>validPrice},
  customers:{create:async(_p:unknown,o:{idempotencyKey:string})=>{if(!customers.has(o.idempotencyKey)){customerCreates++;customers.set(o.idempotencyKey,{id:"cus_a"});}return customers.get(o.idempotencyKey)},
   retrieve:async()=>({id:"cus_a",metadata:{business_id:"a",platform:"servonas"}})},
  checkout:{sessions:{
   create:async(_p:unknown,o:{idempotencyKey:string})=>{if(!sessions.has(o.idempotencyKey)){sessionCreates++;sessions.set(o.idempotencyKey,{id:"cs_a",url:"https://checkout.example.test",status:"open",metadata:{business_id:"a",purpose:"servonas_subscription",plan_key:"growth"}});}return sessions.get(o.idempotencyKey)},
   retrieve:async()=>({id:"cs_a",url:"https://checkout.example.test",status:sessionStatus,metadata:{business_id:"a",purpose:"servonas_subscription",plan_key:"growth"}}),
   listLineItems:async()=>({data:[{price:{id:"price_growth"}}]})
  }}
 });
 return {db,stripe,counts:()=>({sessionCreates,customerCreates}),expire:()=>{sessionStatus="expired"},paid:()=>{existing={stripe_customer_id:"cus_a",stripe_subscription_id:"sub_a",stripe_checkout_session_id:"cs_a"}}};
}
test("checkout is explicit, uses platform billing and resumes without duplicate sessions",async()=>{
 const f=fixture();
 assert.match(await openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test"),/checkout/);
 assert.match(await openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test"),/checkout/);
 assert.deepEqual(f.counts(),{sessionCreates:1,customerCreates:1});
});
test("abandoned checkout expires without granting access; existing paid subscriptions are protected",async()=>{
 const f=fixture();await openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test");
 f.expire();await assert.rejects(()=>openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test"),/expired/);
 f.paid();await assert.rejects(()=>openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test"),/existing subscription/);
 assert.deepEqual(f.counts(),{sessionCreates:1,customerCreates:1});
});
test("unverified prices and foreign customer identities fail closed",async()=>{
 const f=fixture();
 const bad=cast<Stripe>({accounts:account,prices:{retrieve:async()=>({...validPrice,unit_amount:1})}});
 await assert.rejects(()=>openSubscriptionCheckout(f.db,bad,business,"growth",payload,"https://app.example.test"),/price/);
 await openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test");
 const foreign=cast<Stripe>({...f.stripe,prices:{retrieve:async()=>validPrice},
  customers:{retrieve:async()=>({id:"cus_other",metadata:{business_id:"b",platform:"servonas"}})}});
 await assert.rejects(()=>openSubscriptionCheckout(f.db,foreign,business,"growth",payload,"https://app.example.test"),/ownership/);
});
test("prior platform subscription history does not receive another trial",async()=>{
 let reserved:unknown;
 const db=cast<SupabaseClient>({from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:table==="servonas_subscription_plan_prices"?{plan_key:"growth"}:{stripe_customer_id:"cus_a"}})}),
  rpc:async(_name:string,args:{p_payload:unknown})=>{reserved=args.p_payload;return {error:{message:"stop before provider creation"}}}});
 const stripe=cast<Stripe>({accounts:account,prices:{retrieve:async()=>validPrice},
  customers:{retrieve:async()=>({metadata:{business_id:"a",platform:"servonas"}})},subscriptions:{list:async()=>({data:[{id:"sub_old"}]})}});
 await assert.rejects(()=>openSubscriptionCheckout(db,stripe,business,"growth",payload,"https://app.example.test"));
 assert.equal((reserved as typeof payload).trialDays,0);
});

test("completed checkout resumes confirmation without creating a second subscription",async()=>{
 const f=fixture();await openSubscriptionCheckout(f.db,f.stripe,business,"growth",payload,"https://app.example.test");
 // Simulate a completed checkout before its webhook has applied.
 const db=cast<SupabaseClient>({from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>table==="servonas_subscription_plan_prices"?{data:{plan_key:"growth"}}:{data:{stripe_customer_id:"cus_a",stripe_subscription_id:null,stripe_checkout_session_id:"cs_a",status:"checkout_pending"}}})});
 const stripe=cast<Stripe>({...f.stripe,checkout:{sessions:{retrieve:async()=>({id:"cs_a",status:"complete",subscription:"sub_a",metadata:{business_id:"a",purpose:"servonas_subscription",plan_key:"growth"}})}}});
 assert.equal(await openSubscriptionCheckout(db,stripe,business,"growth",payload,"https://app.example.test"),
  "https://app.example.test/api/stripe/subscription-return?session_id=cs_a");
 assert.deepEqual(f.counts(),{sessionCreates:1,customerCreates:1});
});
