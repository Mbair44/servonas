import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type {SupabaseClient} from "@supabase/supabase-js";
import {revokeRentalDepositSessions} from "../lib/communications/rentalDepositRevocation.ts";

test("revocation expires only verified unpaid tenant sessions and preserves accepted payments",async()=>{
 const rows=["open","paid","processing","wrong"].map(id=>({business_id:"tenant",booking_id:"booking",session_id:id,account_id:"acct"}));
 const outcomes=new Map<string,string>(),expired:string[]=[];
 const db={from(table:string){
  if(table==="business_payment_accounts")return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:{provider_account_id:"acct"}};}};
  let patch:any,id:string|undefined;
  const q:any={select(){return q;},limit(){return q;},is(){return q;},eq(k:string,v:string){if(k==="session_id")id=v;return q;},update(p:any){patch=p;return q;},then(resolve:any){
   if(patch&&id){outcomes.set(id,patch.outcome);resolve({error:null});}else resolve({data:rows,error:null});
  }};return q;
 }} as unknown as SupabaseClient;
 const stripe={checkout:{sessions:{
  async retrieve(id:string,_params:any,opts:any){
   assert.equal(opts.stripeAccount,"acct");
   return {id,status:expired.includes(id)?"expired":id==="paid"?"complete":"open",payment_status:id==="paid"?"paid":"unpaid",
    payment_intent:id==="processing"?{status:"processing"}:null,
    metadata:{booking_id:id==="wrong"?"other":"booking",business_id:"tenant",payment_kind:"rental_deposit_request"}};
  },
  async expire(id:string){expired.push(id);}
 }}} as unknown as Stripe;
 assert.equal(await revokeRentalDepositSessions(db,stripe),2);
 assert.deepEqual(expired,["open"]);assert.equal(outcomes.get("open"),"expired");assert.equal(outcomes.get("paid"),"payment_observed");
 assert.equal(outcomes.has("processing"),false);assert.equal(outcomes.has("wrong"),false);
});
