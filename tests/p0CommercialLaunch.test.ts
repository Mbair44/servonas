import test from "node:test";
import assert from "node:assert/strict";
import {platformFeeCollectionEnabled,eligibleAllocation} from "../lib/pricing/platformFeeEngine";
import {billingNotificationDestination,processBillingNotifications} from "../lib/pricing/billingNotifications";
import {changeSubscriptionPlan} from "../lib/pricing/subscriptionChanges";

test("fee collection requires explicit matching environment and account for live",()=>{
 assert.equal(platformFeeCollectionEnabled({}),false);
 assert.equal(platformFeeCollectionEnabled({SERVONAS_PLATFORM_FEE_TEST_MODE:"true",STRIPE_SECRET_KEY:"sk_live_example",STRIPE_SERVONAS_BILLING_MODE:"test"}),false);
 assert.equal(platformFeeCollectionEnabled({SERVONAS_PLATFORM_FEE_TEST_MODE:"true",STRIPE_SECRET_KEY:"sk_test_example",STRIPE_SERVONAS_BILLING_MODE:"test"}),true);
 const live={SERVONAS_PLATFORM_FEE_LIVE_MODE:"true",STRIPE_SECRET_KEY:"sk_live_example",STRIPE_SERVONAS_BILLING_MODE:"live"};
 assert.equal(platformFeeCollectionEnabled(live),false);
 assert.equal(platformFeeCollectionEnabled({...live,STRIPE_SERVONAS_BILLING_ACCOUNT_ID:"acct_example"}),true);
 assert.deepEqual(eligibleAllocation({chargedAmountCents:10000,tipsCents:1000}),{eligibleAmountCents:9000,excludedAmountCents:1000,reason:"mixed_payment_snapshot"});
 assert.throws(()=>eligibleAllocation({chargedAmountCents:100,tipsCents:101}));
});
test("billing notifications default off and test mode redirects with stable idempotency",async()=>{
 assert.equal(billingNotificationDestination("customer@example.com",{}),null);
 const env={SERVONAS_BILLING_NOTIFICATIONS_ENABLED:"true",SERVONAS_BILLING_NOTIFICATION_MODE:"test",SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT:"test@example.com",SERVONAS_BILLING_NOTIFICATIONS_SINCE:"2026-12-01T00:00:00Z",RESEND_API_KEY:"test",EMAIL_FROM:"test@example.com"};
 assert.equal(billingNotificationDestination("customer@example.com",env),"test@example.com");
 const calls:string[]=[];
 const db={rpc:async(name:string)=>{calls.push(name);return name==="p0_prepare_billing_notice"?{data:true}:name==="p0_claim_billing_notices"?{data:[{id:"1",token:"t",kind:"payment_succeeded",audience:"customer",recipient:"customer@example.com"}]}:{data:null};}};
 const send=async(_:unknown,options:any)=>{assert.equal(JSON.parse(options.body).to[0],"test@example.com");assert.equal(options.headers["Idempotency-Key"],"servonas-billing-1");return {ok:true,json:async()=>({id:"email_test"})};};
 assert.deepEqual(await processBillingNotifications(db as any,env,send as any),{sent:1,failed:0,disabled:false});
 assert.deepEqual(calls,["p0_recover_billing_notice_intents","p0_project_billing_notice_intents","p0_claim_billing_notices","p0_prepare_billing_notice","p0_complete_billing_notice"]);
});
test("upgrade requires paid invoice and downgrades cannot alter a trial",async()=>{
 const sub={id:"sub_test",status:"active",items:{data:[{id:"si_test",quantity:1,price:{id:"price_growth"},current_period_end:2000000000}]}};
 const stripe={subscriptions:{update:async(_:string,args:any)=>{assert.equal(args.payment_behavior,"pending_if_incomplete");assert.equal(args.proration_behavior,"always_invoice");return sub;}}};
 const result=await changeSubscriptionPlan({} as any,stripe as any,sub as any,"business","growth","scale","price_scale");
 assert.equal(result.scheduled,false);
 await assert.rejects(()=>changeSubscriptionPlan({} as any,stripe as any,{...sub,status:"trialing"} as any,"business","scale","growth","price_growth"));
});
