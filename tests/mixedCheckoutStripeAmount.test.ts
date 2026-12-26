import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as recovery from "../lib/mixedCheckoutPaymentRecovery.ts";
import {mixedCheckoutPaymentAllocation} from "../lib/mixedCheckoutFinance.ts";

test("Seating for 24 sends canonical deposit or full total to Stripe once",async()=>{
 const source=readFileSync(new URL("../lib/mixedCheckoutStripe.ts",import.meta.url),"utf8");
 for(const [amount,total,tax] of [[4500,9747,747],[9747,9747,747],[3750,7915,415],[5000,10415,415]]){
  const state:any={booking_id:"booking",business_id:"tenant",quote_fingerprint:"fingerprint",
   account_id:"acct_fixture",stripe_key:"mixed-rental-checkout:booking",status:"ready",
   created_at:new Date().toISOString(),submitted_at:null,session_id:null,session_parameters:null,
   accepted_quote:{currency:"USD",totalCents:total,taxCents:tax,depositCents:amount,
    paymentAllocation:mixedCheckoutPaymentAllocation({totalCents:total,taxCents:tax,depositCents:amount})}};
  const db={
   from(table:string){
    const query:any={select:()=>query,eq:()=>query,
     single:async()=>({data:table==="mixed_checkout_payment_state"?state:{status:"pending_payment"},error:null}),
     maybeSingle:async()=>({data:table==="business_payment_accounts"?{provider_account_id:"acct_fixture"}:null,error:null})};
    return query;
   },
   async rpc(name:string,params:any){
    if(name==="freeze_mixed_checkout_session"){
     state.session_parameters=params.p_parameters;state.submitted_at=new Date().toISOString();state.status="submitted";
     return {data:state,error:null};
    }
    assert.equal(name,"attach_mixed_checkout_session");
    state.session_id=params.p_session;state.status=params.p_outcome;return {error:null};
   },
  };
  let creates=0;
  const stripe={checkout:{sessions:{
   create:async(params:any,options:any)=>{
    creates++;assert.equal(params.line_items.length,1);assert.equal(params.line_items[0].price_data.unit_amount,amount);
    assert.equal(params.line_items[0].price_data.currency,"usd");
    assert.equal(options.stripeAccount,"acct_fixture");assert.equal(options.idempotencyKey,state.stripe_key);
    return {id:"cs_fixture",currency:"usd",amount_total:amount,status:"open",payment_status:"unpaid",
     url:"https://checkout.stripe.com/fixture",metadata:params.metadata};
   },
   retrieve:async()=>({id:"cs_fixture",currency:"usd",amount_total:amount,status:"open",payment_status:"unpaid",
    url:"https://checkout.stripe.com/fixture",metadata:state.session_parameters.metadata}),
  }}};
  const modules:Record<string,unknown>={
   "./stripeConnect":{stripePaymentsReady:()=>true},"./pricing/feeLifecycle":{},
   "./pricing/platformFeeEngine":{preparePlatformFee:async()=>({applicationFeeCents:0})},
   "./pricing/persistPaymentAllocation":{persistPaymentAllocation:async()=>({id:"allocation"}),associatePaymentAllocationCheckout:async()=>{}},
   "./mixedCheckoutPaymentRecovery":recovery,"./checkoutObservability":{logCheckoutStage:()=>{}},
  };
  const exports:any={};
  runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
   {exports,require:(name:string)=>{if(!(name in modules))throw Error(name);return modules[name];},Date,console});
  const input={businessId:"tenant",bookingId:"booking",successUrl:"https://example.test/success",cancelUrl:"https://example.test/cancel"};
  assert.equal((await exports.startOrRecoverMixedStripe(db,stripe,input)).kind,"checkout");
  assert.equal((await exports.startOrRecoverMixedStripe(db,stripe,input)).kind,"checkout");
  assert.equal(creates,1);
 }
});
