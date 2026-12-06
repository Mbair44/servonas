import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as invoicePayment from "../lib/invoicePayment.ts";
import {combinedEligibleAllocation} from "../lib/pricing/paymentAllocation.ts";
import {calculateSetupServiceFee,readAcceptedRentalSetup,setupServiceSnapshot} from "../lib/rentalSetupService.ts";
import {mixedCheckoutPaymentAllocation} from "../lib/mixedCheckoutFinance.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {recoverMixedCheckout,verifyMixedStripeSession,type MixedPaymentState} from "../lib/mixedCheckoutPaymentRecovery.ts";

const now=Date.parse("2026-12-03T15:00:00Z");
const attempt:MixedPaymentState={
 booking_id:"booking",business_id:"tenant",quote_fingerprint:"fingerprint",account_id:"acct_fixture",
 stripe_key:"mixed-rental-checkout:booking",status:"submitted",created_at:new Date(now).toISOString(),
 submitted_at:new Date(now).toISOString(),session_id:null,
 session_parameters:{expires_at:now/1000+3600,line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:8388,product_data:{name:"Rental"}}}]},
 accepted_quote:{currency:"USD",depositCents:8388,taxCents:3050,totalCents:33550,paymentAllocation:mixedCheckoutPaymentAllocation({depositCents:8388,taxCents:3050,totalCents:33550})},
};
const session={
 id:"cs_fixture",currency:"usd",amount_total:8388,metadata:{mixed_booking_id:"booking",business_id:"tenant",mixed_quote_fingerprint:"fingerprint"},
 payment_status:"unpaid" as const,status:"open" as const,url:"https://checkout.example.test/",
};
function fixture(attemptForTest=attempt,sessionForTest=session){
 const objects=new Map<string,typeof session>();
 const keys:string[]=[];
 let timeout=false,failAttach=false,attached:string|null=null;
 const deps={
  now:()=>now,
  prepare:async()=>attemptForTest,
  create:async(params:NonNullable<MixedPaymentState["session_parameters"]>,account:string,key:string)=>{
   assert.deepEqual(params,attemptForTest.session_parameters);
   assert.equal(account,attemptForTest.account_id);
   keys.push(key);
   objects.set(key,sessionForTest);
   if(timeout){timeout=false;throw Error("response lost");}
   return objects.get(key)!;
  },
  retrieve:async(id:string,account:string)=>{
   assert.equal(id,session.id);
   assert.equal(account,attemptForTest.account_id);
   return sessionForTest;
  },
  attach:async(_:MixedPaymentState,id:string)=>{
   if(failAttach){failAttach=false;throw Error("database unavailable");}
   attached=id;
  },
 };
 return {objects,keys,deps,timeout:()=>{timeout=true;},failAttach:()=>{failAttach=true;},attached:()=>attached};
}

test("concurrent checkout attempts replay frozen Stripe parameters and one key",async()=>{
 const f=fixture();
 const results=await Promise.all([recoverMixedCheckout(attempt,f.deps),recoverMixedCheckout(attempt,f.deps)]);
 assert.deepEqual(results,[{kind:"checkout",url:session.url},{kind:"checkout",url:session.url}]);
 assert.deepEqual(f.keys,[attempt.stripe_key,attempt.stripe_key]);
 assert.equal(f.objects.size,1);
});

test("ambiguous Stripe timeout and failed database attachment reuse the existing payment",async()=>{
 const f=fixture();
 f.timeout();
 await assert.rejects(recoverMixedCheckout(attempt,f.deps),/response lost/);
 f.failAttach();
 await assert.rejects(recoverMixedCheckout(attempt,f.deps),/database unavailable/);
 assert.equal((await recoverMixedCheckout(attempt,f.deps)).kind,"checkout");
 assert.equal(f.attached(),session.id);
 assert.equal(f.objects.size,1);
 assert.equal(f.keys.length,3);
 await recoverMixedCheckout({...attempt,session_id:session.id},f.deps);
 assert.equal(f.keys.length,3);
});

test("invoice later, paid attempts, and unresolved attempts past their deadline create no session",async()=>{
 const f=fixture();
 assert.equal((await recoverMixedCheckout({...attempt,status:"invoice_later"},f.deps)).kind,"invoice_later");
 assert.equal((await recoverMixedCheckout({...attempt,status:"paid_review"},f.deps)).kind,"review");
 assert.equal((await recoverMixedCheckout({...attempt,status:"ready",session_parameters:null},{...f.deps,prepare:async()=>({...attempt,status:"paid_review"})})).kind,"review");
 assert.equal((await recoverMixedCheckout(attempt,{...f.deps,now:()=>now+3600_000})).kind,"review");
 assert.equal(f.keys.length,0);
});

test("verified Stripe evidence binds account, amount, currency, session and accepted quote",()=>{
 const verify=(overrides:Partial<typeof session>,account="acct_fixture")=>verifyMixedStripeSession(attempt,account,{...session,...overrides});
 assert.equal(verify({}),"session_attached");
 assert.equal(verifyMixedStripeSession(attempt,"acct_fixture",{...session,status:"expired"}),"terminal_review");
 const paid={...session,payment_status:"paid" as const,status:"complete" as const};
 assert.equal(verifyMixedStripeSession(attempt,"acct_fixture",paid),"paid_review");
 assert.equal(verifyMixedStripeSession(attempt,"acct_fixture",paid),"paid_review");
 assert.throws(()=>verify({},"acct_wrong"),/does not match/);
 assert.throws(()=>verify({amount_total:8387}),/does not match/);
 assert.throws(()=>verify({currency:"cad"}),/does not match/);
 assert.throws(()=>verify({metadata:{...session.metadata,mixed_quote_fingerprint:"stale"}}),/does not match/);
 assert.throws(()=>verifyMixedStripeSession({...attempt,session_id:"cs_other"},"acct_fixture",paid),/does not match/);
 assert.equal(verifyMixedStripeSession({...attempt,accepted_quote:{...attempt.accepted_quote,depositCents:33550}},"acct_fixture",{...paid,amount_total:33550}),"paid_review");
});


test("the persisted allocation splits the accepted deposit and tax in integer cents",()=>{
 const allocation=attempt.accepted_quote.paymentAllocation!;
 assert.equal(allocation.eligibleTaxCents,763);
 assert.equal(allocation.eligibleChargeCents,7625);
 assert.equal(allocation.expectedPaymentCents,8388);
 const full=mixedCheckoutPaymentAllocation({depositCents:33550,taxCents:3050,totalCents:33550});
 assert.equal(full?.eligibleTaxCents,3050);
 assert.equal(full?.eligibleChargeCents,30500);
 assert.equal(mixedCheckoutPaymentAllocation({depositCents:0,taxCents:3050,totalCents:33550}),null);
});

test("setup payment recovery reuses the accepted amount after rates change",async()=>{
 const rule={enabled:true,name:"Setup",description:null,minimumChargeCents:1500,pricesByCategory:{Tables:300,Chairs:50}};
 const quantities={Tables:4,Chairs:24};
 const snapshot={setupService:setupServiceSnapshot(rule,quantities,calculateSetupServiceFee(rule,quantities).feeCents,true)};
 const setupAttempt={...attempt,accepted_quote:{...attempt.accepted_quote,snapshot,depositCents:6950,totalCents:13900,taxCents:0,
  paymentAllocation:mixedCheckoutPaymentAllocation({depositCents:6950,totalCents:13900,taxCents:0})},
  session_parameters:{...attempt.session_parameters,line_items:[{quantity:1,price_data:{currency:"usd",unit_amount:6950,product_data:{name:"Rental"}}}]}};
 const f=fixture(setupAttempt,{...session,amount_total:6950});
 f.timeout();
 await assert.rejects(recoverMixedCheckout(setupAttempt,f.deps),/response lost/);
 rule.pricesByCategory.Tables=5000;
 assert.equal((await recoverMixedCheckout(setupAttempt,f.deps)).kind,"checkout");
 assert.equal(f.objects.size,1);
 assert.equal(f.keys[0],f.keys[1]);
 assert.equal(readAcceptedRentalSetup(snapshot)?.feeCents,2400);
 assert.equal(f.objects.get(setupAttempt.stripe_key)?.amount_total,6950);
});

test("subsequent invoice balance checkout charges the persisted balance after setup acceptance",async()=>{
 const rows:Record<string,unknown>={
  invoices:{id:"invoice",business_id:"tenant",invoice_number:"INV-1",currency:"USD",status:"sent",
   grand_total_cents:13900,amount_paid_cents:6950,amount_refunded_cents:0,balance_due_cents:6950,
   customers:{email:"customer@example.test"}},
  business_payment_accounts:{provider_account_id:"acct_fixture"},
 };
 let stripeAmount:number|undefined;
 let ledgerAmount:number|undefined;
 const db={from:(table:string)=>{
  assert.ok(["invoices","payments","business_payment_accounts","business_billing_settings","invoice_events"].includes(table),table);
  const query={
   select:()=>query,eq:()=>query,maybeSingle:async()=>({data:rows[table]}),
   insert:(value:{amount_cents?:number})=>{if(table==="payments")ledgerAmount=value.amount_cents;return query;},
   update:()=>query,
  };
  return query;
 }};
 const io:Record<string,unknown>={
  "next/server":{NextResponse:{redirect:(url:string,status:number)=>Response.redirect(url,status)}},
  "@/lib/invoicePayment":invoicePayment,
  "@/lib/publicDocumentToken":{validPublicDocumentToken:()=>true,publicDocumentTokenHash:()=>""},
  "@/lib/publicInvoiceRateLimit":{allowPublicInvoiceAccess:async()=>true},
  "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
  "@/lib/stripeConnect":{stripeConnectBaseUrl:()=>"https://example.test",stripePaymentsReady:()=>true,
   stripeClient:()=>({checkout:{sessions:{create:async(value:{line_items:{price_data:{unit_amount:number}}[]})=>{
    stripeAmount=value.line_items[0].price_data.unit_amount;
    return {id:"cs_balance",url:"https://stripe.example.test/balance"};
   }}}})},
  "@/lib/pricing/paymentAllocation":{combinedEligibleAllocation},
  "@/lib/pricing/persistPaymentAllocation":{
   persistPaymentAllocation:async(_:unknown,value:{allocation:{expectedPaymentCents:number}})=>{
    assert.equal(value.allocation.expectedPaymentCents,6950);
   },
   associatePaymentAllocationCheckout:async()=>{},
  },
  "@/lib/pricing/platformFeeEngine":{preparePlatformFee:async()=>({applicationFeeCents:0})},
 };
 const exports:Record<string, (...args: any[]) => any>={};
 runInNewContext(ts.transpileModule(readFileSync("app/api/invoice/[token]/checkout/route.ts","utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
 }).outputText,{exports,require:(id:string)=>io[id],URL,crypto,Headers,console});
 const form=new FormData();
 form.set("purpose","balance");
 form.set("requestKey","116ff78d-46fe-4e26-a7b5-59d9eb522c07");
 form.set("partialAmount","1.00");
 const response=await exports.POST(new Request("https://example.test/api/invoice/token/checkout",{method:"POST",body:form}),
  {params:Promise.resolve({token:"token"})});
 assert.equal(response.headers.get("location"),"https://stripe.example.test/balance");
 assert.equal(stripeAmount,6950);
 assert.equal(ledgerAmount,6950);
});
