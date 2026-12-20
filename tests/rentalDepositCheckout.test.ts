import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {ensureRentalDepositCheckout} from "../lib/communications/rentalDepositCheckout.ts";

function fixture(fees=false){
 const booking={id:"booking",business_id:"tenant",booking_number:185,total_cents:50000,deposit_cents:15000,amount_paid_cents:0,payment_request_expires_at:null,payment_request_never_expires:false};
 let active:any=null,serial=0,failAfterCreate=false,claims=0;
 const allocations=new Map<string,any>();
 const sessions=new Map<string,any>(),keys=new Map<string,{params:string;id:string}>();
 const db={
  async rpc(name:string,p:any){
   if(name==="pricing_billing_cycle_bounds")return {data:{cycle_starts_at:"2026-12-01",cycle_ends_at:"2027-01-01"}};
   if(name==="reserve_platform_fee")return {data:{reservation_id:"fee-1",fee_cents:450}};
   if(name==="claim_rental_deposit_attempt"){
    claims++;
    if(p.p_business!==booking.business_id||p.p_amount!==booking.deposit_cents-booking.amount_paid_cents||p.p_amount<=0)return {error:{code:"paid"}};
    active??={id:`attempt-${++serial}`,account_id:p.p_account,amount_cents:p.p_amount,session_id:null,create_params:null,fee_reservation_id:null,created_at:new Date().toISOString()};
    return {data:{...active}};
   }
   if(name==="finish_rental_deposit_attempt"){
    if(!active||active.id!==p.p_attempt||(active.session_id&&active.session_id!==p.p_session)||booking.amount_paid_cents>=booking.deposit_cents)return {data:false};
    active.session_id=p.p_session;
    if(p.p_update_deadline){booking.payment_request_expires_at=p.p_deadline;booking.payment_request_never_expires=p.p_never;}
    return {data:true};
   }
   if(name==="retire_rental_deposit_attempt"){
    if(!active||active.id!==p.p_attempt||active.session_id!==p.p_session)return {data:false};
    active=null;return {data:true};
   }
   throw Error(name);
  },
  from(table:string){
   let patch:any,inserted:any;
   const q:any={
    select(){return q;},eq(){return q;},is(){return q;},
    update(value:any){patch=value;return q;},
    insert(value:any){inserted=value;return q;},
    async maybeSingle(){
     if(table==="business_pricing_profiles")return {data:fees?{plan_key:"starter",rollout_enabled:true,billing_anchor_at:"2026-12-01"}:null};
     if(table==="platform_payment_allocations"&&inserted){
      const row={id:`allocation-${allocations.size+1}`,...inserted};allocations.set(inserted.payment_key,row);return {data:row};
     }
     if(table==="rental_deposit_checkout_attempts")return {data:{create_params:active?.create_params}};
     throw Error(table);
    },
    then(resolve:any){
     if(table==="rental_deposit_checkout_attempts"&&patch&&!active.create_params)Object.assign(active,patch);
     resolve({error:null});
    }
   };
   return q;
  }
 };
 const stripe={checkout:{sessions:{
  async create(params:any,opts:any){
   assert.equal(opts.stripeAccount,"acct_tenant");
   const serialized=JSON.stringify(params),prior=keys.get(opts.idempotencyKey);
   if(prior){assert.equal(prior.params,serialized);return {...sessions.get(prior.id)};}
   const id=`cs_${keys.size+1}`,session={id,status:"open",payment_status:"unpaid",url:`https://checkout.test/${id}`,expires_at:params.expires_at,currency:"usd",amount_total:params.line_items[0].price_data.unit_amount,metadata:params.metadata,payment_intent:null};
   keys.set(opts.idempotencyKey,{params:serialized,id});sessions.set(id,session);
   if(failAfterCreate){failAfterCreate=false;throw Error("network timeout");}
   return {...session};
  },
  async retrieve(id:string,_p:any,opts:any){assert.equal(opts.stripeAccount,"acct_tenant");return {...sessions.get(id)};},
  async expire(id:string){sessions.get(id).status="expired";return {...sessions.get(id)};}
 }}} as unknown as Stripe;
 const run=(authorized=false,deadline:Date|null=new Date(Date.now()+86400000))=>ensureRentalDepositCheckout(db as unknown as SupabaseClient,stripe,booking,"acct_tenant",{site:"https://example.test",deadline,...(authorized?{authorized:{token:"test-token"}}:{})});
 return {booking,run,sessions,keys,allocations,get active(){return active;},get claims(){return claims;},timeout(){failAfterCreate=true;}};
}

test("mobile-created booking and repeated web resend reuse one checkout",async()=>{
 const f=fixture(),a=await f.run(),b=await f.run();
 assert.equal(a.id,b.id);assert.equal(f.keys.size,1);assert.equal(a.amount_total,15000);
});
test("expired session is replaced and no-expiration quote stays open",async()=>{
 const f=fixture(),a=await f.run(false,null);f.sessions.get(a.id).status="expired";
 const b=await f.run(false,null);assert.notEqual(a.id,b.id);assert.equal(f.booking.payment_request_never_expires,true);assert.equal(f.booking.payment_request_expires_at,null);
});
test("concurrent calls and ambiguous network retries use one immutable Stripe key",async()=>{
 const f=fixture();f.timeout();await assert.rejects(f.run(),/reconciled/);
 const results=await Promise.all(Array.from({length:8},()=>f.run()));
 assert.equal(new Set(results.map(s=>s.id)).size,1);assert.equal(f.keys.size,1);
});
test("paid deposit and processing checkout cannot be replaced",async()=>{
 const f=fixture(),a=await f.run();f.sessions.get(a.id).payment_status="paid";
 await assert.rejects(f.run(),/already paid/);assert.equal(f.keys.size,1);
 f.booking.amount_paid_cents=15000;await assert.rejects(f.run(),/already paid/);
});
test("customer authorization replaces staff checkout before collection",async()=>{
 const f=fixture(),a=await f.run(),b=await f.run(true);
 assert.equal(f.sessions.get(a.id).status,"expired");assert.notEqual(a.id,b.id);
 assert.equal(b.metadata?.final_payment_authorized,"true");assert.equal(f.keys.size,2);
});

test("payment request SMS requires current explicit consent and respects opt-out",async()=>{
 const {resolveCurrentSmsConsent}=await import("../lib/smsConsent.ts");
 for(const [customerStatus,ledgerStatus,allowed] of [
  ["express","express",true],["unknown","unknown",false],["express","opted_out",false],["opted_out","express",false],["express","unknown",false]
 ] as const)assert.equal(resolveCurrentSmsConsent({phone:"+15555550123",customerStatus,ledgerStatus}).canSendSms,allowed);
});

test("Connect checkout preserves fee and allocation across concurrent retries",async()=>{
 const oldMode=process.env.SERVONAS_PLATFORM_FEE_TEST_MODE,oldKey=process.env.STRIPE_SECRET_KEY;
 process.env.SERVONAS_PLATFORM_FEE_TEST_MODE="true";process.env.STRIPE_SECRET_KEY="sk_test_fixture";
 try{
  const f=fixture(true);f.timeout();await assert.rejects(f.run());
  const results=await Promise.all([f.run(),f.run()]);
  assert.equal(results[0].id,results[1].id);assert.equal(f.keys.size,1);assert.equal(f.allocations.size,1);
  const params=JSON.parse([...f.keys.values()][0].params);
  assert.equal(params.payment_intent_data.application_fee_amount,450);
  assert.equal(params.metadata.servonas_fee_reservation_id,"fee-1");
  assert.equal(params.line_items[0].price_data.unit_amount,15000);
 }finally{
  if(oldMode===undefined)delete process.env.SERVONAS_PLATFORM_FEE_TEST_MODE;else process.env.SERVONAS_PLATFORM_FEE_TEST_MODE=oldMode;
  if(oldKey===undefined)delete process.env.STRIPE_SECRET_KEY;else process.env.STRIPE_SECRET_KEY=oldKey;
 }
});
