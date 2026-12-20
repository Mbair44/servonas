import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {revokeRentalDepositSessions} from "../lib/communications/rentalDepositRevocation.ts";
import {reconcileWithDepositRevocations} from "../lib/platformFeeReconciliationWithRevocations.ts";

test("existing reconciliation survives a failed revocation scan",async()=>{
 const calls:string[]=[],logs:string[]=[];
 const result=await reconcileWithDepositRevocations(async()=>{calls.push("reconcile");return {resolved:3};},
  async()=>{calls.push("revoke");throw Error("database unavailable");},message=>logs.push(message));
 assert.deepEqual(calls,["reconcile","revoke"]);
 assert.deepEqual(result,{resolved:3,revokedDepositSessions:0,revocationScanFailed:true});
 assert.equal(logs.length,1);
});
test("existing reconciliation errors remain visible",async()=>{
 await assert.rejects(reconcileWithDepositRevocations(async()=>{throw Error("fee failure");},async()=>1),/fee failure/);
});
test("successful reconciliation reports revocations",async()=>{
 assert.deepEqual(await reconcileWithDepositRevocations(async()=>({resolved:2}),async()=>4),
  {resolved:2,revokedDepositSessions:4,revocationScanFailed:false});
});

function fixture(ids:string[]){
 const rows=ids.map(id=>({business_id:"tenant",booking_id:"booking",session_id:id,account_id:"acct",
  lease_token:"lease-"+id,attempt_count:1}));
 const updates=new Map<string,any>(),expired:string[]=[],retrieved:string[]=[],logs:unknown[][]=[];
 let claimError=false,writeFailure="",stripeFailure="";const state=new Map(ids.map(id=>[id,"open"]));
 const db={async rpc(name:string,args:any){
  assert.equal(name,"claim_rental_deposit_revocations");assert.equal(args.p_limit,20);
  return claimError?{error:{code:"unavailable"}}:{data:rows,error:null};
 },from(table:string){
  if(table==="business_payment_accounts")return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:{provider_account_id:"acct"}};}};
  let patch:any;const filters:Record<string,string>={};
  const q:any={update(p:any){patch=p;return q;},eq(k:string,v:string){filters[k]=v;return q;},is(){return q;},select(){return q;},async maybeSingle(){
   const id=filters.session_id;assert.equal(filters.lease_token,"lease-"+id);
   if(writeFailure===id)return {error:{code:"write_failed"}};
   updates.set(id,patch);return {data:{session_id:id},error:null};
  }};return q;
 }} as unknown as SupabaseClient;
 const stripe={checkout:{sessions:{
  async retrieve(id:string,_params:any,opts:any){
   assert.equal(opts.stripeAccount,"acct");retrieved.push(id);
   if(stripeFailure===id)throw Error("ambiguous Stripe response");
   const s=state.get(id);
   return {id,status:expired.includes(id)?"expired":s==="paid"?"complete":"open",payment_status:s==="paid"?"paid":"unpaid",
    payment_intent:s==="processing"?{status:"processing"}:null,
    metadata:{booking_id:id==="wrong"?"other":"booking",business_id:"tenant",payment_kind:"rental_deposit_request"}};
  },
  async expire(id:string,_params:any,opts:any){assert.equal(opts.idempotencyKey,`rental-reconciliation:expire:${id}:lease-${id}`);expired.push(id);}
 }}} as unknown as Stripe;
 const run=async()=>{const original=console.error;console.error=(...args)=>{logs.push(args);};
  try{return await revokeRentalDepositSessions(db,stripe);}finally{console.error=original;}};
 return {run,updates,expired,retrieved,logs,state,claimFails(){claimError=true;},
  failStripe(id:string){stripeFailure=id;},failWrite(id:string){writeFailure=id;}};
}

test("a failed revocation is rescheduled without blocking later eligible sessions",async()=>{
 const f=fixture(["network","open","paid","processing","wrong"]);f.failStripe("network");
 f.state.set("paid","paid");f.state.set("processing","processing");
 assert.equal(await f.run(),2);
 assert.deepEqual(f.expired,["open"]);
 assert.equal(f.updates.get("open").outcome,"expired");
 assert.equal(f.updates.get("paid").outcome,"payment_observed");
 for(const id of ["network","processing","wrong"]){
  assert.ok(f.updates.get(id).next_attempt_at);assert.equal(f.updates.get(id).lease_token,null);
 }
 assert.equal(f.logs.length,3);
});
test("failed resolution writes are observable and do not stop other rows",async()=>{
 const f=fixture(["first","second"]);f.failWrite("first");
 assert.equal(await f.run(),1);assert.equal(f.updates.get("second").outcome,"expired");
 assert.ok(f.logs.length>=1);
});
test("a scan error is surfaced for the isolated caller",async()=>{
 const f=fixture([]);f.claimFails();await assert.rejects(f.run(),/revocation_claim_failed/);
});
test("retrying after an ambiguous expiration re-reads the session without expiring twice",async()=>{
 const f=fixture(["already-expired"]);f.expired.push("already-expired");
 assert.equal(await f.run(),1);assert.deepEqual(f.expired,["already-expired"]);
 assert.equal(f.updates.get("already-expired").outcome,"expired");
});
