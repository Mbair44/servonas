import assert from "node:assert/strict";
import {test} from "node:test";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {classifyMixedCheckoutSession,verifyMixedFullRefund} from "../lib/mixedCheckoutEvidence.ts";
import {issueMixedCheckoutIdentity,verifyMixedCheckoutIdentity,acceptServerMixedCheckout} from "../lib/mixedCheckoutIdentity.ts";
import {reconcileMixedStripeSession} from "../lib/mixedCheckoutFinalization.ts";
import {recoverMixedCheckout} from "../lib/mixedCheckoutPaymentRecovery.ts";
import type {MixedPaymentState} from "../lib/mixedCheckoutPaymentRecovery.ts";

const attempt:MixedPaymentState={
 booking_id:"booking",business_id:"tenant",quote_fingerprint:"fingerprint",account_id:"acct_fixture",
 stripe_key:"mixed-rental-checkout:booking",status:"submitted",created_at:"2026-12-03T15:00:00Z",
 submitted_at:"2026-12-03T15:00:00Z",session_id:"cs_fixture",accepted_quote:{
  currency:"USD",depositCents:8388,totalCents:33550,taxCents:3050,paymentAllocation:null,
 },session_parameters:{payment_intent_data:{application_fee_amount:252}},
};
const payment={
 id:"pi_fixture",status:"succeeded",amount_received:8388,currency:"usd",
 latest_charge:{id:"ch_fixture",payment_intent:"pi_fixture",amount_captured:8388,currency:"usd",captured:true,paid:true,
  amount_refunded:0,application_fee:{id:"fee_fixture",amount:252,charge:"ch_fixture",account:"acct_fixture"}},
};
const session={
 id:"cs_fixture",mode:"payment",currency:"usd",amount_total:8388,status:"complete",payment_status:"paid",payment_intent:payment,
 metadata:{business_id:"tenant",mixed_booking_id:"booking",mixed_quote_fingerprint:"fingerprint"},
};
const checkout=(value:unknown)=>value as Stripe.Checkout.Session;

test("requires authoritative session, captured intent and exact fee evidence",()=>{
 const result=classifyMixedCheckoutSession(attempt,"acct_fixture",checkout(session));
 assert.deepEqual(result,{kind:"paid",evidence:{account:"acct_fixture",session:"cs_fixture",intent:"pi_fixture",charge:"ch_fixture",
  amount:8388,currency:"USD",feeAmount:252,feeId:"fee_fixture",refundDetected:false}});
 const changed=(input:Partial<typeof session>)=>checkout({...session,...input});
 assert.throws(()=>classifyMixedCheckoutSession(attempt,"acct_other",checkout(session)),/match/);
 assert.throws(()=>classifyMixedCheckoutSession(attempt,"acct_fixture",changed({currency:"cad"})),/match/);
 assert.throws(()=>classifyMixedCheckoutSession(attempt,"acct_fixture",changed({metadata:{...session.metadata,mixed_quote_fingerprint:"wrong"}})),/match/);
 assert.throws(()=>classifyMixedCheckoutSession(attempt,"acct_fixture",changed({payment_intent:{...payment,amount_received:8387}})),/match/);
 assert.throws(()=>classifyMixedCheckoutSession(attempt,"acct_fixture",changed({payment_intent:{...payment,latest_charge:{
  ...payment.latest_charge,application_fee:{...payment.latest_charge.application_fee,amount:251},
 }}})),/match/);
 const refunded=classifyMixedCheckoutSession(attempt,"acct_fixture",changed({payment_intent:{...payment,latest_charge:{
  ...payment.latest_charge,amount_refunded:8388,
 }}}));
 assert.ok(refunded.kind==="paid"&&refunded.evidence.refundDetected);
});

test("only a verified terminal unpaid session can release submitted stock",()=>{
 const expired={...session,status:"expired",payment_status:"unpaid"};
 for(const unresolved of ["requires_payment_method","processing","requires_capture"]){
  assert.equal(classifyMixedCheckoutSession(attempt,"acct_fixture",checkout({
   ...expired,payment_intent:{...payment,status:unresolved},
  })).kind,"pending");
 }
 assert.equal(classifyMixedCheckoutSession(attempt,"acct_fixture",checkout({
  ...expired,payment_intent:{...payment,status:"canceled"},
 })).kind,"expired");
 assert.equal(classifyMixedCheckoutSession(attempt,"acct_fixture",checkout({...expired,payment_intent:null})).kind,"expired");
});

test("mocked Stripe reconciliation resubmits verified evidence without another charge after a database error",async()=>{
 const calls:string[]=[];
 let fail=true;
 const db={rpc:async(name:string,params:Record<string,unknown>)=>{
  calls.push(name);
  if(name==="finalize_mixed_checkout_with_confirmation_event"){
   assert.equal((params.p_evidence as {amount:number}).amount,8388);
   if(fail){fail=false;return {data:null,error:{code:"57014"}};}
  }
  return {data:"finalized",error:null};
 }} as unknown as SupabaseClient;
 const stripe={checkout:{sessions:{retrieve:async(id:string,_:object,options:{stripeAccount:string})=>{
  assert.equal(id,"cs_fixture");
  assert.equal(options.stripeAccount,"acct_fixture");
  calls.push("retrieve");
  return checkout(session);
 }}}} as unknown as Stripe;
 await assert.rejects(reconcileMixedStripeSession(db,stripe,attempt,"acct_fixture","cs_fixture"),/needs reconciliation/);
 assert.equal(await reconcileMixedStripeSession(db,stripe,attempt,"acct_fixture","cs_fixture"),"finalized");
 assert.deepEqual(calls,["retrieve","attach_mixed_checkout_session","finalize_mixed_checkout_with_confirmation_event","record_mixed_checkout_review",
  "retrieve","attach_mixed_checkout_session","finalize_mixed_checkout_with_confirmation_event"]);
});

test("refund resolution checks the original full charge and unique successful refunds",()=>{
 const input={paymentIntentId:"pi_fixture",chargeId:"ch_fixture",amountCents:8388,currency:"USD"};
 const charge={...payment.latest_charge,refunded:true,amount_refunded:8388} as unknown as Stripe.Charge;
 const refund={id:"re_fixture",amount:8388,charge:"ch_fixture",payment_intent:"pi_fixture",currency:"usd",status:"succeeded"} as Stripe.Refund;
 assert.deepEqual(verifyMixedFullRefund(input,charge,[refund],false),[{id:"re_fixture",amount:8388}]);
 assert.throws(()=>verifyMixedFullRefund(input,charge,[refund],true),/full refund/);
 assert.throws(()=>verifyMixedFullRefund(input,charge,[{...refund,status:"pending"}],false),/reconcile/);
 assert.throws(()=>verifyMixedFullRefund(input,charge,[{...refund,amount:4194},{...refund,amount:4194}],false),/reconcile/);
});

test("server-issued identity survives line reordering and provider metadata refresh, and rejects cross-session replay",()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",now=1000;
 const context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999};
 const accepted={window:{rentalDate:"2033-08-09",email:"fixture@example.test"},account:"acct_fixture",quote:{
  totalCents:8388,lines:[{kind:"package",id:"2",quantity:1},{kind:"rental",id:"1",quantity:1}],
  snapshot:{calculationId:"first",lines:[{id:"1",taxCents:100,providerDetails:{id:"first"}}]},
 }};
 const token=issueMixedCheckoutIdentity(secret,context,accepted,now);
 const equivalent={...accepted,quote:{...accepted.quote,lines:[...accepted.quote.lines].reverse(),
  snapshot:{calculationId:"second",lines:[{id:"1",taxCents:100,providerDetails:{id:"second"}}]}}};
 assert.equal(verifyMixedCheckoutIdentity(secret,context,accepted,token,now),verifyMixedCheckoutIdentity(secret,context,equivalent,token,now));
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,{...context,businessId:"other"},accepted,token,now),/does not match/);
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,{...context,verifiedCheckoutSessionId:"other"},accepted,token,now),/does not match/);
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,{...accepted,quote:{...accepted.quote,totalCents:8389}},token,now),/does not match/);
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,accepted,token,10000),/no longer available/);
});

test("identity binds every authoritative checkout dimension while ignoring only volatile metadata",()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",now=1000;
 const context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999999999999};
 const accepted={window:{firstName:"A",lastName:"Customer",email:"a@example.test",phone:"4805550100",address:"1 Main St",city:"Mesa",zipCode:"85201",rentalDate:"2033-08-09",startTime:"09:00",endTime:"17:00"},account:"acct_fixture",quote:{
  businessId:"tenant",currency:"USD",schedule:{eventDate:"2033-08-09",pickupDate:"2033-08-09",eventStartTime:"09:00",pickupTime:"17:00"},
  lines:[{kind:"package",id:"seating-24",quantity:1,revision:"rev-1",components:[{inventoryItemId:"chair",quantity:24,category:"Tables & Chairs",listUnitPriceCents:375}]}],
  equipment:[{inventoryItemId:"chair",quantity:24}],delivery:{eligible:true,feeCents:0,taxCents:0,providerDetails:{distance:3}},discount:null,setupService:null,
  subtotalCents:9000,rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500,displayMode:"exclusive",
  paymentAllocation:{flow:"public_rental_checkout",currency:"USD",expectedPaymentCents:4500},snapshot:{settings:{displayMode:"exclusive"},customerExempt:false,lines:[{id:"chair",amountCents:9000,taxCents:0,providerDetails:{calculationId:"volatile-a"}}]}
 }};
 const token=issueMixedCheckoutIdentity(secret,context,accepted,now);
 const volatile={...accepted,quote:{...accepted.quote,lines:[{...accepted.quote.lines[0],name:"Renamed package",category:"Furniture",components:[{...accepted.quote.lines[0].components[0],name:"Renamed chair",category:"Furniture"}]}],delivery:{...accepted.quote.delivery,providerDetails:{distance:99}},snapshot:{...accepted.quote.snapshot,providerDetails:{requestId:"new"},lines:[{...accepted.quote.snapshot.lines[0],providerDetails:{calculationId:"volatile-b"},description:"Presentation-only"}]}}};
 assert.doesNotThrow(()=>verifyMixedCheckoutIdentity(secret,context,volatile,token,now));
 const rejects:[string,(q:any)=>any][]=[
  ["pricing",q=>({...q,totalCents:9100})],["inventory",q=>({...q,equipment:[{inventoryItemId:"table",quantity:24}]})],
  ["address",q=>q],["schedule",q=>({...q,schedule:{...q.schedule,eventDate:"2033-08-10"}})],
  ["tenant",q=>({...q,businessId:"other"})],["payment mode",q=>({...q,paymentMode:{kind:"full_payment"}})],["allocation",q=>({...q,paymentAllocation:{...q.paymentAllocation,expectedPaymentCents:4600}})],
 ];
 for(const [label,change] of rejects){
  const quote=label==="address"?accepted.quote:{...change(accepted.quote),...(label==="address"?{}:{})};
  const window=label==="address"?{...accepted.window,address:"2 Main St"}:accepted.window;
  assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,{...accepted,window,quote},token,now),/does not match/,label);
 }
});

test("equivalent ZIP and ZIP+4 address windows verify with the same quote identity",()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",now=1000;
 const context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999};
 const accepted={window:{rentalDate:"2033-08-09",email:"fixture@example.test",address:"1925 South Rock Court",city:"Gilbert",zipCode:"85295"},account:"acct_fixture",quote:{
  totalCents:9000,lines:[{kind:"package",id:"seating-24",quantity:1}],snapshot:{lines:[{id:"seating-24",taxCents:0}]},
 }};
 const token=issueMixedCheckoutIdentity(secret,context,accepted,now);
 assert.equal(verifyMixedCheckoutIdentity(secret,context,{...accepted,window:{...accepted.window,zipCode:"85295-4971"}},token,now),
  verifyMixedCheckoutIdentity(secret,context,accepted,token,now));
});

test("identity normalization rejects different ZIPs and street addresses while preserving authoritative ZIP+4 for reservation persistence",async()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",now=1000;
 const context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999999999999};
 const accepted={window:{rentalDate:"2033-08-09",email:"fixture@example.test",address:"1925 South Rock Court",city:"Gilbert",zipCode:"85295-4971"},account:"acct_fixture",quote:{
  totalCents:9000,lines:[{kind:"package",id:"seating-24",quantity:1}],snapshot:{lines:[{id:"seating-24",taxCents:0}]},
 }};
 const token=issueMixedCheckoutIdentity(secret,context,accepted,now);
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,{...accepted,window:{...accepted.window,zipCode:"85296"}},token,now),/does not match/);
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,{...accepted,window:{...accepted.window,address:"1926 South Rock Court"}},token,now),/does not match/);
 let rpcWindow:Record<string,unknown>|undefined;
 const db={rpc:async(name:string,params:Record<string,unknown>)=>{assert.equal(name,"accept_mixed_checkout_quote");rpcWindow=params.p_window as Record<string,unknown>;return {data:{status:"pending_payment",booking_id:"booking"},error:null};}} as never;
 await acceptServerMixedCheckout(db,secret,context,accepted,token);
 assert.equal(rpcWindow?.zipCode,"85295-4971");
});

test("reservation payload preserves an unselected setup service as null",async()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",now=1000;
 const context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999999999999};
 const accepted={window:{rentalDate:"2033-08-09",email:"fixture@example.test"},account:"acct_fixture",quote:{
  businessId:"tenant",currency:"USD",schedule:{eventDate:"2033-08-09",pickupDate:"2033-08-09",eventStartTime:"09:00",pickupTime:"17:00"},
  lines:[{kind:"package",id:"seating-24",quantity:1,unitPriceCents:9000}],snapshot:{settings:{displayMode:"exclusive"},setupService:null,lines:[{id:"seating-24",taxCents:0}]},
  setupService:null,subtotalCents:9000,rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,deliveryFeeCents:0,taxCents:0,totalCents:9000,depositCents:4500,remainingBalanceCents:4500,displayMode:"exclusive",paymentAllocation:{expectedPaymentCents:4500,currency:"USD",flow:"public_rental_checkout",taxSplitStatus:"available",eligibleTaxCents:0,eligibleChargeCents:4500},delivery:{eligible:true,feeCents:0,taxCents:0},equipment:[]
 }};
 const token=issueMixedCheckoutIdentity(secret,context,accepted,now);
 let rpcQuote:Record<string,unknown>|undefined;
 const db={rpc:async(name:string,params:Record<string,unknown>)=>{if(name==="register_booking_confirmation_origin")return {data:null,error:null};assert.equal(name,"accept_mixed_checkout_quote");rpcQuote=params.p_quote as Record<string,unknown>;return {data:{status:"ready",booking_id:"booking"},error:null};}} as never;
 await acceptServerMixedCheckout(db,secret,context,accepted,token);
 assert.equal(rpcQuote?.setupService,null);
 assert.equal((rpcQuote?.snapshot as Record<string,unknown>).setupService,null);
});

test("a reduced browser submit payload cannot reuse a quote identity after server repricing",()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999999999999};
 const accepted={window:{rentalDate:"2033-08-09",email:"fixture@example.test"},account:"acct_fixture",quote:{
  totalCents:9000,lines:[{kind:"package",id:"seating-24",quantity:1,components:[{inventoryItemId:"chair",category:"Tables & Chairs"}]}],
  snapshot:{calculationId:"authoritative",lines:[{id:"seating-24",taxCents:0}]},
 }};
 const token=issueMixedCheckoutIdentity(secret,context,accepted,1000);
 const reduced={...accepted,quote:{totalCents:9000,lines:accepted.quote.lines.map(({id,quantity})=>({kind:"package",id,quantity})),snapshot:{}}};
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,reduced,token,1000),/does not match/);
 assert.throws(()=>verifyMixedCheckoutIdentity(secret,context,{...accepted,quote:{...accepted.quote,totalCents:9100}},token,1000),/does not match/);
});

test("two-request furniture review preserves the accepted contract through reservation and Stripe session creation",async()=>{
 const secret="fixture-key-at-least-thirty-two-bytes",context={businessId:"tenant",verifiedCheckoutSessionId:"server-session",expiresAt:9999999999999};
 const reviewed={window:{firstName:"A",lastName:"Customer",email:"a@example.test",phone:"4805550100",address:"1 Main St",city:"Mesa",zipCode:"85201",rentalDate:"2033-08-09",rentalEndDate:"2033-08-09",startTime:"09:00",endTime:"17:00"},account:"acct_fixture",quote:{
  businessId:"tenant",currency:"USD",schedule:{eventDate:"2033-08-09",pickupDate:"2033-08-09",eventStartTime:"09:00",pickupTime:"17:00"},
  lines:[{kind:"package",id:"seating-24",quantity:1,revision:"rev-1",name:"Seating for 24",components:[{inventoryItemId:"chair",quantity:24,category:"Tables & Chairs",name:"White Folding Chair",listUnitPriceCents:375}]}],
  equipment:[{inventoryItemId:"chair",quantity:24}],delivery:{eligible:true,feeCents:10000,taxCents:0,providerDetails:{distance:3}},discount:null,setupService:null,
  subtotalCents:9000,rentalSubtotalCents:9000,addonSubtotalCents:0,discountCents:0,deliveryFeeCents:10000,taxCents:0,totalCents:19000,depositCents:9500,remainingBalanceCents:9500,displayMode:"exclusive",
  paymentAllocation:{flow:"public_rental_checkout",currency:"USD",expectedPaymentCents:9500,eligibleChargeCents:9500,eligibleTaxCents:0,prohibitedTipsCents:0,prohibitedRefundableSecurityDepositCents:0,prohibitedOverpaymentCents:0,taxSplitStatus:"available",version:1} as const,snapshot:{settings:{displayMode:"exclusive"},customerExempt:false,lines:[{id:"chair",amountCents:9000,taxCents:0,providerDetails:{calculationId:"review"}}]}
 }};
 const identity=issueMixedCheckoutIdentity(secret,context,reviewed);
 const regenerated={...reviewed,quote:{...reviewed.quote,lines:[{...reviewed.quote.lines[0],name:"Furniture package",components:[{...reviewed.quote.lines[0].components[0],name:"Chair"}]}],delivery:{...reviewed.quote.delivery,providerDetails:{distance:4}},snapshot:{...reviewed.quote.snapshot,lines:[{...reviewed.quote.snapshot.lines[0],providerDetails:{calculationId:"submit"}}]}}};
 assert.doesNotThrow(()=>verifyMixedCheckoutIdentity(secret,context,regenerated,identity));
 let reserved=false,created=false;
 const db={rpc:async(name:string)=>{if(name==="accept_mixed_checkout_quote"){reserved=true;return {data:{status:"pending_payment",booking_id:"booking"},error:null};}return {data:null,error:null};}} as unknown as SupabaseClient;
 await acceptServerMixedCheckout(db,secret,context,regenerated,identity);
 const state:MixedPaymentState={booking_id:"booking",business_id:"tenant",quote_fingerprint:"fingerprint",account_id:"acct_fixture",stripe_key:"mixed-rental-checkout:booking",status:"submitted",created_at:"2033-08-09T09:00:00Z",submitted_at:"2033-08-09T09:00:00Z",session_id:null,accepted_quote:{currency:"USD",depositCents:9500,totalCents:19000,taxCents:0,paymentAllocation:regenerated.quote.paymentAllocation},session_parameters:{expires_at:9999999999,line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:9500,product_data:{name:"Rental booking payment"}}}]}};
 const result=await recoverMixedCheckout(state,{now:()=>1000,prepare:async()=>state,create:async(params,account,key)=>{created=true;assert.equal(account,"acct_fixture");assert.equal(key,state.stripe_key);assert.equal(params.line_items?.[0].price_data?.unit_amount,9500);return {id:"cs_fixture",currency:"usd",amount_total:9500,status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/cs_fixture",metadata:{business_id:"tenant",mixed_booking_id:"booking",mixed_quote_fingerprint:"fingerprint"}};},retrieve:async()=>{throw Error("not expected");},attach:async()=>undefined});
 assert.equal(reserved,true);assert.equal(created,true);assert.deepEqual(result,{kind:"checkout",url:"https://checkout.stripe.com/cs_fixture"});
});

test("fulfillment retries a failed email and skips completed work on repeated delivery",async()=>{
 const {readFileSync}=await import("node:fs");
 const {runInNewContext}=await import("node:vm");
 const {default:ts}=await import("typescript");
 const source=readFileSync(new URL("../lib/mixedCheckoutFulfillment.ts",import.meta.url),"utf8");
 const exports={} as {deliverMixedCheckoutFulfillment(db:unknown,scope:unknown):Promise<boolean>};
 let state="pending",emailCalls=0,smsSends=0;
 const eventKeys=new Set<string>();
 const modules:Record<string,unknown>={
  "./rentalBookingJob":{ensureRentalBookingJob:async()=> "job"},
  "./communications/rentalBookingEmailService":{
   sendRentalBookingConfirmationEmail:async()=>({ok:++emailCalls>1}),
   sendRentalBookingBusinessNotification:async()=>({ok:true}),
  },
  "./communications/rentalBookingConfirmationSms":{sendRentalBookingConfirmationSms:async()=>{
   if(smsSends)return {ok:true,duplicate:true};
   smsSends++;
   return {ok:true};
  }},
  "./communications/bookingPaymentReceiptEmailService":{sendBookingPaymentReceiptEmail:async()=>({ok:true})},
  "./bookingFunnel":{recordBookingFunnelEvent:async(_:unknown,input:{eventKey:string})=>{
   if(eventKeys.has(input.eventKey))return {error:{code:"23505"}};
   eventKeys.add(input.eventKey);
   return {error:null};
  }},
 };
 runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports,require:(name:string)=>modules[name],console});
 const db={
  rpc:async(name:string,params:{p_ok?:boolean})=>{
   if(name==="claim_mixed_checkout_fulfillment"){
    if(state==="complete")return {data:null};
    state="running";
    return {data:"claim"};
   }
   assert.equal(name,"finish_mixed_checkout_fulfillment");
   state=params.p_ok?"complete":"failed";
   return {error:null};
  },
  from(table:string){
   const query={select:()=>query,eq:()=>query,in:()=>query,limit:async()=>({data:[],error:null}),
    single:async()=>({data:{status:"confirmed",customer_id:"customer",amount_paid_cents:8388,total_cents:33550},error:null})};
   assert.ok(["bookings","job_communication_events"].includes(table));
   return query;
  },
 };
 const scope={businessId:"tenant",bookingId:"booking"};
 await assert.rejects(exports.deliverMixedCheckoutFulfillment(db,scope),/delivery review/);
 assert.equal(state,"failed");
 assert.equal(await exports.deliverMixedCheckoutFulfillment(db,scope),true);
 assert.equal(state,"complete");
 assert.equal(await exports.deliverMixedCheckoutFulfillment(db,scope),false);
 assert.equal(emailCalls,2);
 assert.equal(smsSends,1);
 assert.equal(eventKeys.size,4);
});
