import test from "node:test";
import assert from "node:assert/strict";
import {markNewBookingTaxLifecycle} from "../lib/taxLifecycle/accepted.ts";
import {matchTaxLines,postTaxJob,TaxReviewError,type TaxJob} from "../lib/taxLifecycle/worker.ts";

process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION="final_payment";
const snapshot={calculationId:"taxcalc_1",providerMetadata:{connectedAccountId:"acct_123"},settings:{calculationMethod:"automatic",displayMode:"exclusive"},lines:[
 {id:"rental",amountCents:8000,taxCents:664,providerDetails:{}},
 {id:"setup",amountCents:1800,taxCents:0,providerDetails:{}},
 {id:"delivery",amountCents:5000,taxCents:0,providerDetails:null}
]};
test("only opted-in automatic new quotes receive account-bound evidence",()=>{
 assert.equal(markNewBookingTaxLifecycle(snapshot,undefined).taxLifecycle,undefined);
 assert.equal(markNewBookingTaxLifecycle(snapshot,"first_successful_payment","2026-12-16T00:00:00Z").taxLifecycle,undefined);
 const marked=markNewBookingTaxLifecycle(snapshot,"final_payment","2026-12-16T00:00:00Z");
 assert.deepEqual(marked.taxLifecycle,{version:1,recognition:"final_payment",startAt:"2026-12-16T00:00:00.000Z",connectedAccountId:"acct_123",calculationId:"taxcalc_1",displayMode:"exclusive",taxCents:664,lines:[{reference:"rental",amountCents:8000,taxCents:664},{reference:"setup",amountCents:1800,taxCents:0}]});
 assert.throws(()=>markNewBookingTaxLifecycle({...snapshot,providerMetadata:null},"final_payment","2026-12-16T00:00:00Z"));
 assert.equal(markNewBookingTaxLifecycle({...snapshot,settings:{...snapshot.settings,calculationMethod:"manual"}},"final_payment","2026-12-16T00:00:00Z").taxLifecycle,undefined);
});
test("transaction lines must match accepted amounts, references and tax",()=>{
 const expected=[{reference:"rental",amountCents:8000,taxCents:664}];
 assert.equal(matchTaxLines(expected,[{id:"tax_li",reference:"rental",amount:8000,amount_tax:664}]).size,1);
 assert.throws(()=>matchTaxLines(expected,[{id:"tax_li",reference:"rental",amount:8000,amount_tax:0}]),TaxReviewError);
});
const job:TaxJob={id:"j",business_id:"b",booking_id:"booking",connected_account_id:"acct_123",kind:"booking",reference:"servonas:booking:booking",calculation_id:"taxcalc_1",original_job_id:null,lease_token:"lease",payload:markNewBookingTaxLifecycle(snapshot,"final_payment","2026-12-16T00:00:00Z").taxLifecycle as TaxJob["payload"]};
function dbFor(account:string,original?:unknown){return {rpc:async()=>({data:true,error:null}),from:(table:string)=>({select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:table==="business_payment_accounts"?{provider_account_id:account}:original,error:null})})})})})} as any;}
test("posts once using stable connected-account idempotency and validates lines",async()=>{
 let options:any;const stripe={tax:{transactions:{createFromCalculation:async(_:unknown,o:unknown)=>{options=o;return {id:"tax_1",reference:job.reference,type:"transaction",currency:"usd"};},listLineItems:async function*(){yield {id:"l1",reference:"rental",amount:8000,amount_tax:664};yield {id:"l2",reference:"setup",amount:1800,amount_tax:0};}}}} as any;
 assert.equal(await postTaxJob(job,dbFor("acct_123"),stripe),"tax_1");
 assert.deepEqual(options,{stripeAccount:"acct_123",idempotencyKey:job.reference});
 await assert.rejects(()=>postTaxJob(job,dbFor("acct_other"),stripe),TaxReviewError);
});
test("partial reversal uses original Stripe line IDs and exact allocated tax",async()=>{
 let params:any,options:any;
 const original={business_id:"b",booking_id:"booking",connected_account_id:"acct_123",status:"posted",stripe_transaction_id:"tax_1",payload:job.payload};
 const stripe={tax:{transactions:{listLineItems:async function*(id:string){if(id==="rev_1"){yield {reversal:{original_line_item:"l1"},amount:-2000,amount_tax:-166};return;}yield {id:"l1",reference:"rental",amount:8000,amount_tax:664};yield {id:"l2",reference:"setup",amount:1800,amount_tax:0};},createReversal:async(p:unknown,o:unknown)=>{params=p;options=o;return {id:"rev_1",type:"reversal",reference:"refund",reversal:{original_transaction:"tax_1"}};}}}} as any;
 const refund={...job,kind:"refund" as const,reference:"refund",original_job_id:"j",payload:{...job.payload,lines:[{reference:"rental",amountCents:2000,taxCents:166}]}};
 assert.equal(await postTaxJob(refund,dbFor("acct_123",original),stripe),"rev_1");
 assert.deepEqual(params.line_items,[{original_line_item:"l1",reference:"rental-refund",amount:-2000,amount_tax:-166}]);
 assert.equal(options.idempotencyKey,"refund");
});
test("full reversal uses Stripe full mode only for the entire original transaction",async()=>{
 let params:any;
 const original={business_id:"b",booking_id:"booking",connected_account_id:"acct_123",status:"posted",stripe_transaction_id:"tax_1",payload:job.payload};
 const stripe={tax:{transactions:{listLineItems:async function*(id:string){
  if(id==="rev_full"){yield {reversal:{original_line_item:"l1"},amount:-8000,amount_tax:-664};yield {reversal:{original_line_item:"l2"},amount:-1800,amount_tax:0};return;}
  yield {id:"l1",reference:"rental",amount:8000,amount_tax:664};yield {id:"l2",reference:"setup",amount:1800,amount_tax:0};
 },createReversal:async(p:unknown)=>{params=p;return {id:"rev_full",type:"reversal",reference:"refund",reversal:{original_transaction:"tax_1"}};}}}} as any;
 const refund={...job,kind:"refund" as const,reference:"refund",original_job_id:"j",payload:{...job.payload,fullReversal:true}};
 assert.equal(await postTaxJob(refund,dbFor("acct_123",original),stripe),"rev_full");
 assert.equal(params.mode,"full");assert.equal(params.line_items,undefined);
});
