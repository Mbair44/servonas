import test from "node:test";
import assert from "node:assert/strict";
import {processAmendmentRefundIntent} from "../lib/financial/amendmentRefundWorker.ts";

function db(claim:any,payment:any={provider_payment_intent_id:"pi_test",currency:"USD"},account:any={provider_account_id:"acct_test",charges_enabled:true}){
 const calls:any[]=[];return {calls,rpc:async(name:string,args:any)=>{calls.push([name,args]);return name.startsWith("claim_")?{data:claim,error:null}:{data:null,error:null};},from:(table:string)=>({select:()=>({eq(){return this},maybeSingle:async()=>({data:table==="payments"?payment:account}),}),})} as any;
}
test("refund worker executes a claimed refund with deterministic provider identity",async()=>{
 const d=db({id:"intent",payment_id:"payment",allocation_cents:2400,provider_idempotency_key:"key",status:"processing"});let called:any;
 const result=await processAmendmentRefundIntent({db:d,providerFactory:()=>({refunds:{create:async(input:any,options:any)=>{called={input,options};return{id:"re_test",status:"succeeded"};}}})},{businessId:"business",intentId:"intent"});
 assert.equal(result.status,"succeeded");assert.equal(called.options.idempotencyKey,"key");assert.equal(called.input.amount,2400);assert.equal(d.calls.at(-1)?.[0],"reconcile_invoice_refund");
});
test("unknown provider outcomes require reconciliation before retry",async()=>{
 const d=db({id:"intent",payment_id:"payment",allocation_cents:2400,provider_idempotency_key:"key",status:"processing"});
 const result=await processAmendmentRefundIntent({db:d,providerFactory:()=>({refunds:{create:async()=>{throw new Error("provider timeout");}}})},{businessId:"business",intentId:"intent"});
 assert.equal(result.status,"manual_review");assert.match(d.calls.at(-1)?.[1].p_failure_message,/unknown/i);
});
