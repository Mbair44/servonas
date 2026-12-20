import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {closeVerifiedCheckoutClaim} from "../lib/bookingManage/closeVerifiedCheckoutClaim";

function database(){
 const rows=[
  {business_id:"tenant",booking_id:"booking",session_id:"session",status:"active"},
  {business_id:"other",booking_id:"booking",session_id:"session",status:"active"},
  {business_id:"tenant",booking_id:"booking",session_id:"other-session",status:"active"},
 ];
 const db={from(table:string){
  assert.equal(table,"p0_booking_checkout_claims");
  return {update(patch:Record<string,unknown>){
   const filters:Record<string,string>={};
   const query={eq(key:string,value:string){filters[key]=value;return query;},
    then(resolve:(value:unknown)=>void){
     for(const row of rows)if(Object.entries(filters).every(([key,value])=>row[key as keyof typeof row]===value))Object.assign(row,patch);
     resolve({error:null});
    }};
   return query;
  }};
 }};
 return {db,rows};
}

test("verified deposit closes only its own active session and is replay-safe",async()=>{
 const {db,rows}=database();
 await closeVerifiedCheckoutClaim(db,"tenant","booking","session");
 await closeVerifiedCheckoutClaim(db,"tenant","booking","session");
 assert.deepEqual(rows.map(row=>row.status),["paid","active","active"]);
});
test("missing checkout identity fails before writing",async()=>{
 const {db,rows}=database();
 await assert.rejects(closeVerifiedCheckoutClaim(db,"tenant","booking",""),/identity/);
 assert.deepEqual(rows.map(row=>row.status),["active","active","active"]);
});
test("webhook closes claims after verified fulfillment and before marking the event processed",async()=>{
 const route=await readFile(new URL("../app/api/stripe/webhook/route.ts",import.meta.url),"utf8");
 const branch=route.slice(route.indexOf('if (bookingId && eventSession.payment_status === "paid")'));
 const verification=branch.indexOf('intent.status!=="succeeded"');
 const ledger=branch.indexOf('requireDatabaseSuccess(ledgerPayment.error');
 const fulfillment=branch.indexOf('await fulfillPaidRentalBooking');
 const close=branch.indexOf('await closeVerifiedCheckoutClaim');
 const processed=branch.indexOf('const processed=await');
 assert.ok(verification>=0&&verification<ledger&&ledger<fulfillment&&fulfillment<close&&close<processed);
 assert.match(branch,/requireDatabaseSuccess\(closed.error,"close_checkout_claim"/);
});
