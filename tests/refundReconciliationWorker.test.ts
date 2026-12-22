import test from "node:test";
import assert from "node:assert/strict";
import {reconcilePlatformFeeCases} from "../lib/pricing/reconciliationWorker.ts";

function fixture(accountMatches:boolean){
 const updates:Record<string,unknown>[]=[];
 const db={from(table:string){
  const q:any={
   select(){return q},in(){return q},lte(){return q},eq(){return q},
   limit:async()=>({data:[{id:"case",business_id:"business",reservation_id:"reservation",connected_account_id:"acct_test",exception_type:"refund_uncertain",retry_count:0}],error:null}),
   maybeSingle:async()=>({data:table==="platform_fee_reservations"?{business_id:"business",provider_charge_id:"ch_test"}:
    table==="business_payment_accounts"?{provider_account_id:accountMatches?"acct_test":"acct_other"}:
    table==="platform_fee_refunds"?{status:"succeeded"}:null,error:null}),
   update(value:Record<string,unknown>){updates.push(value);return q},
   then(resolve:(value:unknown)=>void){resolve({error:null})}
  };return q;
 }} as any;
 const stripe={refunds:{list:(p:unknown,o:unknown)=>{
  assert.deepEqual(p,{charge:"ch_test",limit:100});assert.deepEqual(o,{stripeAccount:"acct_test"});
  return (async function*(){yield {id:"re_test",amount:100,status:"succeeded"};})();
 }}} as any;
 return {db,stripe,updates};
}

test("a recovered refund case resolves after verifying the provider and tenant",async()=>{
 const {db,stripe,updates}=fixture(true);
 assert.deepEqual(await reconcilePlatformFeeCases(db,stripe),{resolved:1,failed:0});
 assert.equal(updates[0].status,"resolved");
});
test("refund recovery rejects a mismatched connected account",async()=>{
 const {db,stripe,updates}=fixture(false);
 assert.deepEqual(await reconcilePlatformFeeCases(db,stripe),{resolved:0,failed:1});
 assert.equal(updates[0].status,"retrying");
});
