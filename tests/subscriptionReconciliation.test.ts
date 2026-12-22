import {test} from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {reconcileSubscription} from "../lib/pricing/subscriptionReconciliation";

process.env.STRIPE_SERVONAS_BILLING_ACCOUNT_ID="acct_platform";
process.env.STRIPE_SERVONAS_BILLING_MODE="test";
function fixture(plan:"growth"|"scale",options:{status?:string;paid?:boolean;trial?:boolean;foreign?:boolean}={}){
 const price="price_"+plan,amount=plan==="growth"?5000:15000;
 const calls:Record<string,unknown>[]=[];
 const stripe={
  accounts:{retrieve:async()=>({id:"acct_platform"})},
  prices:{retrieve:async()=>({active:true,livemode:false,product:{active:true,livemode:false},currency:"usd",
   unit_amount:amount,recurring:{interval:"month",interval_count:1}})},
  subscriptions:{retrieve:async()=>({id:"sub_1",livemode:false,metadata:{business_id:options.foreign?"other":"biz",platform:"servonas"},
   customer:"cus_1",status:options.status??"active",items:{data:[{quantity:1,price:{id:price}}]},
   trial_start:options.trial?100:undefined,trial_end:options.trial?100+30*86400:undefined,
   latest_invoice:{status:options.paid===false?"open":"paid",amount_paid:amount,customer:"cus_1",
    lines:{data:[{price:{id:price},amount}]}},cancel_at_period_end:false})},
  checkout:{sessions:{retrieve:async()=>({id:"cs_1",status:"complete",subscription:"sub_1",customer:"cus_1",
   metadata:{purpose:"servonas_subscription",business_id:"biz"}})}},
 } as unknown as Stripe;
 const db={
  from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:
   table==="business_platform_subscriptions"?{stripe_customer_id:"cus_1",stripe_subscription_id:null,stripe_checkout_session_id:"cs_1",reconciliation_version:0}:
   table==="servonas_subscription_plan_prices"?{plan_key:plan}:{plan_key:plan,state:"open",session_id:"cs_1",payload:{priceId:price,trialDays:30}}
  })}),
  rpc:async(_name:string,args:Record<string,unknown>)=>{calls.push(args);return {data:"reconciled"};},
 } as unknown as SupabaseClient;
 return {stripe,db,calls};
}
test("verified initial Growth and Scale payments reach atomic reconciliation",async()=>{
 for(const plan of ["growth","scale"] as const){
  const f=fixture(plan);
  assert.equal(await reconcileSubscription(f.db,"biz","sub_1",undefined,f.stripe),"reconciled");
  assert.equal((f.calls[0].p_snapshot as {paidVerified:boolean}).paidVerified,true);
 }
});
test("failed payment, foreign subscription and unapproved trial cannot grant access",async()=>{
 for(const options of [{paid:false},{foreign:true},{status:"trialing"},{status:"incomplete",paid:false}]){
  const f=fixture("growth",options);
  await assert.rejects(()=>reconcileSubscription(f.db,"biz","sub_1",undefined,f.stripe));
  assert.equal(f.calls.length,0);
 }
});
test("approved checkout trial is distinguished from a paid invoice",async()=>{
 const f=fixture("growth",{status:"trialing",trial:true,paid:false});
 await reconcileSubscription(f.db,"biz","sub_1",undefined,f.stripe);
 assert.equal((f.calls[0].p_snapshot as {trialVerified:boolean}).trialVerified,true);
 assert.equal((f.calls[0].p_snapshot as {paidVerified:boolean}).paidVerified,false);
});
test("a downgrade may use a verified paid current period, but an upgrade cannot",async()=>{
 const run=async(previous:"growth"|"scale",target:"growth"|"scale",recorded=false)=>{
  const old="price_"+previous,price="price_"+target,now=Math.floor(Date.now()/1000);
  const f=fixture(target);
  const stripe={...f.stripe,subscriptions:{retrieve:async()=>({
   id:"sub_1",livemode:false,metadata:{business_id:"biz",platform:"servonas"},customer:"cus_1",status:"active",
   items:{data:[{quantity:1,price:{id:price}}]},cancel_at_period_end:false,
   latest_invoice:{id:"in_old",status:"paid",amount_paid:previous==="scale"?15000:5000,customer:"cus_1",
    lines:{data:[{price:{id:old},amount:5000,period:{end:now+3600}}]}}
  })}} as unknown as Stripe;
  const calls:Record<string,unknown>[]=[];
  const db={from:(table:string)=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:
   table==="business_platform_subscriptions"?{stripe_customer_id:"cus_1",stripe_subscription_id:"sub_1",stripe_price_id:old,plan_key:previous,status:"active",reconciliation_version:1}:
   table==="servonas_subscription_plan_prices"?{plan_key:target}:recorded?{amount_cents:5000}:null
  })}),rpc:async(_name:string,args:Record<string,unknown>)=>{calls.push(args);return {data:"reconciled"}}} as unknown as SupabaseClient;
  await reconcileSubscription(db,"biz","sub_1",undefined,stripe);
  return calls[0].p_snapshot as {paidVerified:boolean;paidInvoiceId:string|null};
 };
 assert.equal((await run("scale","growth")).paidVerified,true);
 assert.equal((await run("growth","scale")).paidVerified,false);
});

test("concurrent version conflicts reread and retry without weakening other errors",async()=>{
 const f=fixture("growth",{status:"trialing",trial:true,paid:false});
 const rpc=f.db.rpc.bind(f.db);let count=0;
 (f.db as any).rpc=async(...args:any[])=>++count<3?{error:{code:"40001"}}:(rpc as any)(...args);
 assert.equal(await reconcileSubscription(f.db,"biz","sub_1",undefined,f.stripe),"reconciled");
 assert.equal(count,3);
 const denied=fixture("growth");let deniedCount=0;
 (denied.db as any).rpc=async()=>{deniedCount++;return {error:{code:"42501"}}};
 await assert.rejects(()=>reconcileSubscription(denied.db,"biz","sub_1",undefined,denied.stripe));
 assert.equal(deniedCount,1);
});
